import json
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
    # 1. Sample Category:Prime Earth Characters
    cm = fetch_json({
        "action": "query",
        "list": "categorymembers",
        "cmtitle": "Category:Prime Earth Characters",
        "cmlimit": "20",
        "format": "json",
    })
    print("First 20 Prime Earth Characters:")
    for item in cm.get("query", {}).get("categorymembers", []):
        print(" -", item["pageid"], item["title"])

    # 2. Fetch Batman (Bruce Wayne) & Clark Kent & Diana of Themyscira with redirects=1
    page = fetch_json({
        "action": "query",
        "titles": "Bruce Wayne (Prime Earth)|Clark Kent (Prime Earth)|Diana of Themyscira (Prime Earth)|Dick Grayson (Prime Earth)",
        "redirects": "1",
        "prop": "revisions|categories|pageimages|info",
        "rvprop": "content",
        "rvslots": "main",
        "pithumbsize": "400",
        "cllimit": "50",
        "inprop": "url",
        "format": "json",
    })
    pages = page.get("query", {}).get("pages", {})
    for pid, pdata in pages.items():
        print("=" * 60)
        print("Page ID:", pid, "Title:", pdata.get("title"), "URL:", pdata.get("fullurl"))
        print("Thumbnail:", pdata.get("thumbnail"))
        cats = [c["title"] for c in pdata.get("categories", [])]
        print("Categories sample:", cats[:15])
        revs = pdata.get("revisions", [])
        if revs:
            text = revs[0]["slots"]["main"]["*"]
            print("Wikitext first 3500 chars:\n", text[:3500])


if __name__ == "__main__":
    main()
