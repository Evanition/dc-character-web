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
        "titles": "Batman (Bruce Wayne)|Richard Grayson (Prime Earth)|Harley Quinn (Prime Earth)",
        "redirects": "1",
        "prop": "revisions",
        "rvprop": "content",
        "rvslots": "main",
        "format": "json",
    })
    for pid, pdata in page.get("query", {}).get("pages", {}).items():
        print("=" * 60)
        print("TITLE:", pdata.get("title"), "ID:", pid)
        revs = pdata.get("revisions", [])
        if not revs:
            continue
        text = revs[0]["slots"]["main"]["*"]
        # Print template keys
        keys = re.findall(r"^\|\s*([A-Za-z0-9_]+)\s*=", text, flags=re.MULTILINE)
        print("Template keys:", keys)
        # Print section headings
        headings = re.findall(r"^==+\s*(.+?)\s*==+", text, flags=re.MULTILINE)
        print("Headings:", headings)
        # Print Links / Recommended / Relationships sections if any
        for sec in ["Links and References", "Related", "Relationships", "Overview", "Personality"]:
            m = re.search(rf"==+\s*{re.escape(sec)}\s*==+(.*?)(?=\n==|\Z)", text, flags=re.DOTALL | re.IGNORECASE)
            if m:
                print(f"--- Section {sec} ---\n", m.group(1)[:800])
        # Also print | Overview and | Notes or | Allies/Enemies
        for k in ["Allies", "Enemies", "Overview", "Links"]:
            m = re.search(rf"^\|\s*{k}\s*=(.*?)(?=\n\||\n\}})", text, flags=re.DOTALL | re.MULTILINE)
            if m:
                print(f"--- Field {k} ---\n", m.group(1)[:600])


if __name__ == "__main__":
    main()
