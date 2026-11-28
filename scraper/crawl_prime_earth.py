import argparse
import concurrent.futures
import json
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://dc.fandom.com/api.php"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json",
}
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "wiki_cache.sqlite"


def fetch_json(params: dict, retries: int = 6) -> dict:
    url = f"{API}?{urllib.parse.urlencode(params)}"
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if attempt == retries - 1:
                raise
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            if exc.code == 429:
                wait = float(retry_after) if (retry_after and retry_after.isdigit()) else min(45.0, 5.0 * (2 ** attempt))
            else:
                wait = 2.0 * (attempt + 1)
            print(f"  [retry {attempt+1}] HTTP {exc.code} -> sleeping {wait:.1f}s", flush=True)
            time.sleep(wait)
        except Exception as exc:
            if attempt == retries - 1:
                raise
            wait = 2.0 * (attempt + 1)
            print(f"  [retry {attempt+1}] {exc} -> sleeping {wait:.1f}s", flush=True)
            time.sleep(wait)
    return {}


def init_db(conn: sqlite3.Connection) -> None:
    conn.execute("""
        CREATE TABLE IF NOT EXISTS category_members (
            pageid INTEGER PRIMARY KEY,
            title TEXT UNIQUE NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS redirects (
            source_title TEXT PRIMARY KEY,
            target_title TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS pages (
            title TEXT PRIMARY KEY,
            pageid INTEGER,
            fullurl TEXT,
            thumbnail TEXT,
            categories_json TEXT,
            wikitext TEXT,
            fetched_at REAL
        )
    """)
    conn.commit()


def sync_category_members(
    conn: sqlite3.Connection,
    category: str = "Category:Prime Earth Characters",
    refresh: bool = False,
) -> list[str]:
    conn.execute("""
        CREATE TABLE IF NOT EXISTS sync_state (
            key TEXT PRIMARY KEY,
            value TEXT
        )
    """)
    conn.commit()

    done_key = f"cat_synced:{category}"
    already_synced = conn.execute(
        "SELECT value FROM sync_state WHERE key = ?", (done_key,)
    ).fetchone()
    if already_synced and not refresh:
        rows = conn.execute("SELECT title FROM category_members ORDER BY title").fetchall()
        print(f"Loaded {len(rows)} cached category members from SQLite ({category}).")
        return [r[0] for r in rows]

    print(f"Fetching category members for {category}...")
    cmcontinue = None
    total = 0
    while True:
        params = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": category,
            "cmtype": "page",
            "cmlimit": "500",
            "format": "json",
        }
        if cmcontinue:
            params["cmcontinue"] = cmcontinue
        data = fetch_json(params)
        members = data.get("query", {}).get("categorymembers", [])
        with conn:
            for m in members:
                conn.execute(
                    "INSERT OR IGNORE INTO category_members (pageid, title) VALUES (?, ?)",
                    (m["pageid"], m["title"]),
                )
        total += len(members)
        if total % 2500 == 0 or not data.get("continue", {}).get("cmcontinue"):
            print(f"  Fetched {total} titles...")
        cmcontinue = data.get("continue", {}).get("cmcontinue")
        if not cmcontinue:
            break
        time.sleep(0.05)

    with conn:
        conn.execute(
            "INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)",
            (done_key, str(total)),
        )

    rows = conn.execute("SELECT title FROM category_members ORDER BY title").fetchall()
    print(f"Total unique category members stored: {len(rows)}")
    return [r[0] for r in rows]


def fetch_batch_http(titles: list[str]) -> tuple[list[tuple[str, str]], dict[str, dict]]:
    merged_pages: dict[str, dict] = {}
    redirects_out: list[tuple[str, str]] = []
    cont_params: dict[str, str] = {}

    while True:
        params = {
            "action": "query",
            "titles": "|".join(titles),
            "redirects": "1",
            "prop": "revisions|pageimages|categories|info",
            "rvprop": "content",
            "rvslots": "main",
            "cllimit": "500",
            "pithumbsize": "400",
            "inprop": "url",
            "format": "json",
        }
        params.update(cont_params)
        data = fetch_json(params, retries=6)
        query = data.get("query", {})

        for redir in query.get("redirects", []):
            redirects_out.append((redir["from"], redir["to"]))
        for norm in query.get("normalized", []):
            redirects_out.append((norm["from"], norm["to"]))

        for pid_str, pdata in query.get("pages", {}).items():
            entry = merged_pages.setdefault(pid_str, {})
            for k, v in pdata.items():
                if k == "revisions":
                    entry.setdefault("revisions", []).extend(v)
                elif k == "categories":
                    entry.setdefault("categories", []).extend(v)
                elif v:
                    entry[k] = v
                elif k not in entry:
                    entry[k] = v

        cont = data.get("continue")
        if cont and ("rvcontinue" in cont or "picontinue" in cont or "clcontinue" in cont):
            cont_params = cont
            time.sleep(0.05)
        else:
            break

    return redirects_out, merged_pages


def write_batch_db(
    conn: sqlite3.Connection,
    db_lock: threading.Lock,
    redirects_out: list[tuple[str, str]],
    merged_pages: dict[str, dict],
) -> int:
    saved = 0
    now = time.time()
    with db_lock:
        with conn:
            for src, dst in redirects_out:
                conn.execute(
                    "INSERT OR REPLACE INTO redirects (source_title, target_title) VALUES (?, ?)",
                    (src, dst),
                )
            for pid_str, pdata in merged_pages.items():
                title = pdata.get("title")
                if not title:
                    continue
                pid = int(pid_str)
                if pid < 0 or "missing" in pdata:
                    conn.execute(
                        "INSERT OR REPLACE INTO pages (title, pageid, fullurl, thumbnail, categories_json, wikitext, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (title, pid, pdata.get("fullurl", ""), "", "[]", "", now),
                    )
                    continue
                revs = pdata.get("revisions", [])
                wikitext = revs[0]["slots"]["main"]["*"] if revs else ""
                thumb = pdata.get("thumbnail", {}).get("source", "")
                cats = [c["title"] for c in pdata.get("categories", [])]
                conn.execute(
                    "INSERT OR REPLACE INTO pages (title, pageid, fullurl, thumbnail, categories_json, wikitext, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (title, pid, pdata.get("fullurl", ""), thumb, json.dumps(cats), wikitext, now),
                )
                saved += 1
    return saved


def main():
    parser = argparse.ArgumentParser(description="Crawl DC Fandom characters via MediaWiki API")
    parser.add_argument("--category", type=str, default="Category:Characters", help="MediaWiki category to crawl")
    parser.add_argument("--refresh-category", action="store_true", help="Re-sync category membership list")
    parser.add_argument("--limit", type=int, default=0, help="Max uncached titles to fetch in this run (0 = all)")
    parser.add_argument("--batch-size", type=int, default=40, help="Titles per API query (max 50)")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent HTTP batch workers")
    parser.add_argument("--delay", type=float, default=0.05, help="Delay between batches per worker")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.execute("PRAGMA journal_mode=WAL")
    init_db(conn)

    all_titles = sync_category_members(conn, category=args.category, refresh=args.refresh_category)

    fetched_titles = {r[0] for r in conn.execute("SELECT title FROM pages").fetchall()}
    redir_map = {r[0]: r[1] for r in conn.execute("SELECT source_title, target_title FROM redirects").fetchall()}

    pending = []
    for t in all_titles:
        resolved = redir_map.get(t, t)
        if t in fetched_titles or resolved in fetched_titles:
            continue
        pending.append(t)

    if args.limit > 0:
        pending = pending[: args.limit]

    print(f"Pending titles to fetch: {len(pending)} (already cached: {len(all_titles) - len(pending)})")

    if pending:
        batches = [pending[i : i + args.batch_size] for i in range(0, len(pending), args.batch_size)]
        db_lock = threading.Lock()
        total_saved = 0
        done_titles = 0
        failed_batches = 0

        def process_one(batch: list[str]) -> tuple[int, int]:
            redirects_out, merged_pages = fetch_batch_http(batch)
            saved = write_batch_db(conn, db_lock, redirects_out, merged_pages)
            if args.delay > 0:
                time.sleep(args.delay)
            return len(batch), saved

        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            futures = {pool.submit(process_one, b): b for b in batches}
            for fut in concurrent.futures.as_completed(futures):
                b = futures[fut]
                try:
                    n_done, n_saved = fut.result()
                    done_titles += n_done
                    total_saved += n_saved
                except Exception as exc:
                    failed_batches += 1
                    print(f"  [batch error] {b[0]}.. ({len(b)} items): {exc}")
                if done_titles % 450 < args.batch_size or done_titles >= len(pending):
                    print(
                        f"  Progress: {done_titles}/{len(pending)} titles processed "
                        f"({total_saved} pages saved, {failed_batches} failed batches)",
                        flush=True,
                    )

    total_pages = conn.execute("SELECT COUNT(*) FROM pages WHERE pageid > 0").fetchone()[0]
    print(f"Done! Total valid cached character pages in SQLite: {total_pages}")


if __name__ == "__main__":
    main()
