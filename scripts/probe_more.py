import json
import re
import urllib.parse
import urllib.request

API = "https://dc.fandom.com/api.php"
HEADERS = {"User-Agent": "DCRelationalGraphIndexer/1.0 (local research app)"}


def fetch_json(params: dict) -> dict:
    url = f"{API}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    page = fetch_json({
        "action": "query",
        "titles": "Joker (Prime Earth)|Harleen Quinzel (Prime Earth)|Alfred Pennyworth (Prime Earth)|Lois Lane (Prime Earth)|Lex Luthor (Prime Earth)|Barry Allen (Prime Earth)",
        "redirects": "1",
        "prop": "revisions|categories",
        "rvprop": "content",
        "rvslots": "main",
        "cllimit": "50",
        "format": "json",
    })
    for pid, pdata in page.get("query", {}).get("pages", {}).items():
        print("=" * 60)
        print("TITLE:", pdata.get("title"), "ID:", pid)
        cats = [c["title"] for c in pdata.get("categories", []) if "Family" in c["title"] or "members" in c["title"] or "Rogues" in c["title"] or "Allies" in c["title"] or "Friends" in c["title"]]
        print("Interesting Cats:", cats[:15])
        revs = pdata.get("revisions", [])
        if revs:
            text = revs[0]["slots"]["main"]["*"]
            for k in ["Relatives", "Affiliation", "MaritalStatus", "Overview", "Recommended"]:
                m = re.search(rf"^\|\s*{k}\s*=(.*?)(?=\n\|\s*[A-Za-z0-9_]+\s*=|\n\}})", text, flags=re.DOTALL | re.MULTILINE)
                if m:
                    print(f"--- {k} ---\n", m.group(1).strip()[:500])


if __name__ == "__main__":
    main()
