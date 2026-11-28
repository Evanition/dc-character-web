import colorsys
import json
import math
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "wiki_cache.sqlite"
OUT_PATH = ROOT / "web" / "public" / "data" / "dc_graph.json"

# Precompiled regexes
RE_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
RE_REF_FULL = re.compile(r"<ref[^>]*>.*?</ref>", re.DOTALL | re.IGNORECASE)
RE_REF_SELF = re.compile(r"<ref[^>]*/\s*>", re.IGNORECASE)
RE_HTML_TAG = re.compile(r"</?(?:small|big|sup|sub|span|div|center|u|s|font)[^>]*>", re.IGNORECASE)
RE_BR = re.compile(r"<br\s*/?>", re.IGNORECASE)
RE_LINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]")

RELATION_RULES: list[tuple[str, str, re.Pattern[str], bool]] = [
    # (category, canonical_label, pattern, reverse_if_passive)
    ("familial", "twin", re.compile(r"\btwin\s+(?:brother|sister|sibling)\b", re.I), False),
    ("familial", "parent", re.compile(r"\b(?:biological|adoptive|foster)?\s*(?:father|mother)\s+(?:of|to)\b", re.I), False),
    ("familial", "child", re.compile(r"\b(?:biological|adoptive|foster)?\s*(?:son|daughter)\s+(?:of|to)\b", re.I), False),
    ("familial", "sibling", re.compile(r"\b(?:half[- ]?|step[- ]?)?(?:brother|sister|sibling)\s+(?:of|to)\b", re.I), False),
    ("familial", "clone", re.compile(r"\bclone\s+of\b", re.I), False),
    ("rivalry", "arch-nemesis", re.compile(r"\barch[- ]?(?:nemesis|enemy|foe|rival)\b", re.I), False),
    ("rivalry", "sworn enemy", re.compile(r"\b(?:sworn|mortal|greatest|deadliest)\s+enemy\b", re.I), False),
    ("rivalry", "nemesis", re.compile(r"\bnemesis\b", re.I), False),
    ("rivalry", "rival", re.compile(r"\b(?:rival|rivalry|rivaled)\b", re.I), False),
    ("rivalry", "enemy", re.compile(r"\b(?:enemy|enemies|antagonist|adversary|foe|archvillain)\b", re.I), False),
    ("rivalry", "betrayer", re.compile(r"\bbetrayed\b", re.I), False),
    ("rivalry", "clashed with", re.compile(r"\b(?:fought|battled|clashed\s+with|confronted|defeated|attacked)\b", re.I), False),
    ("rivalry", "slayer", re.compile(r"\b(?:killed|murdered|assassinated)\b", re.I), False),
    ("romantic", "ex-lover", re.compile(r"\bex[- ]?(?:girlfriend|boyfriend|lover|wife|husband|fianc[eé]e?|partner)\b", re.I), False),
    ("romantic", "spouse", re.compile(r"\b(?:married\s+to|married|husband\s+of|wife\s+of|spouse\s+of)\b", re.I), False),
    ("romantic", "fiancé(e)", re.compile(r"\bfianc[eé]e?\b", re.I), False),
    ("romantic", "romantic partner", re.compile(r"\b(?:girlfriend|boyfriend|lover|love\s+interest|romantic\s+partner|romantically\s+involved|fell\s+in\s+love\s+with)\b", re.I), False),
    ("mentorship", "father figure", re.compile(r"\bfather\s+figure\b", re.I), False),
    ("mentorship", "mother figure", re.compile(r"\bmother\s+figure\b", re.I), False),
    ("mentorship", "mentor", re.compile(r"\b(?:mentor|mentored|trained|taught|apprentice\s+of|prot[eé]g[eé]\s+of|sidekick\s+(?:to|of))\b", re.I), False),
    ("mentorship", "sidekick / protégé", re.compile(r"\b(?:sidekick|prot[eé]g[eé]|apprentice|ward)\b", re.I), False),
    ("mentorship", "recruiter / leader", re.compile(r"\b(?:recruited\s+by|recruited|led\s+by|commanded\s+by|second[- ]in[- ]command)\b", re.I), False),
    ("mentorship", "successor", re.compile(r"\b(?:succeeded|took\s+over\s+from|successor\s+to|replaced)\b", re.I), False),
    ("mentorship", "creator", re.compile(r"\b(?:created\s+by|creator\s+of)\b", re.I), False),
    ("mentorship", "butler / caretaker", re.compile(r"\b(?:butler|caretaker|guardian|bodyguard)\b", re.I), False),
    ("friendship", "best friend", re.compile(r"\bbest\s+friends?\b", re.I), False),
    ("friendship", "close friend", re.compile(r"\b(?:close|childhood|lifelong|old|dear|trusted)\s+friends?\b", re.I), False),
    ("friendship", "friend", re.compile(r"\bfriends?\b|\bfriendship\b", re.I), False),
    ("friendship", "trusted ally", re.compile(r"\b(?:trusted|close|longtime|frequent)\s+ally\b", re.I), False),
    ("friendship", "ally", re.compile(r"\b(?:ally|allies|allied\s+with|joined\s+forces\s+with|teamed\s+up\s+with)\b", re.I), False),
    ("friendship", "saved / assisted", re.compile(r"\b(?:saved|rescued|helped|assisted|worked\s+(?:with|alongside)|fought\s+alongside)\b", re.I), False),
    ("friendship", "partner", re.compile(r"\b(?:crime[- ]fighting\s+partner|partner\s+in\s+crime|partnered\s+with|partners)\b", re.I), False),
    ("friendship", "colleague", re.compile(r"\b(?:colleague|coworker|co[- ]worker|fellow\s+reporter|teammate|comrade)\b", re.I), False),
]


def slugify(title: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", title).strip("-").lower()
    return s or "unknown"


def strip_templates(text: str) -> str:
    """Remove simple MediaWiki {{...}} templates while keeping {{c|...}} text if simple."""
    out = []
    depth = 0
    i = 0
    n = len(text)
    while i < n:
        if text[i : i + 2] == "{{":
            depth += 1
            i += 2
        elif text[i : i + 2] == "}}" and depth > 0:
            depth -= 1
            i += 2
        elif depth == 0:
            out.append(text[i])
            i += 1
        else:
            i += 1
    return "".join(out)


def clean_wikitext(raw: str, keep_links: bool = False) -> str:
    text = RE_COMMENT.sub("", raw)
    text = RE_REF_FULL.sub("", text)
    text = RE_REF_SELF.sub("", text)
    text = RE_BR.sub("\n", text)
    text = RE_HTML_TAG.sub("", text)
    text = re.sub(r"</?(?:b|i|strong|em)>", "", text, flags=re.I)
    text = strip_templates(text)
    if not keep_links:
        text = RE_LINK.sub(lambda m: m.group(2) or m.group(1), text)
    text = re.sub(r"'{2,5}", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_character_template(wikitext: str) -> dict[str, str]:
    """Extract top-level fields from {{DC Database:Character Template ...}}."""
    start = wikitext.find("{{DC Database:Character Template")
    if start == -1:
        start = wikitext.find("{{DC Database:")
    if start == -1:
        return {}

    # Walk matching braces to isolate the template block
    depth = 0
    i = start
    n = len(wikitext)
    block_end = n
    while i < n:
        if wikitext[i : i + 2] == "{{":
            depth += 1
            i += 2
        elif wikitext[i : i + 2] == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                block_end = i
                break
        else:
            i += 1

    block = wikitext[start:block_end]
    # Split top-level parameters at depth == 1 (inside outer {{ ... }}, outside inner {{ }} and [[ ]])
    fields: dict[str, str] = {}
    cur_key = None
    cur_val: list[str] = []
    tpl_depth = 0
    lnk_depth = 0
    i = 0
    m = len(block)
    while i < m:
        ch2 = block[i : i + 2]
        if ch2 == "{{":
            tpl_depth += 1
            cur_val.append(ch2)
            i += 2
            continue
        if ch2 == "}}":
            tpl_depth = max(0, tpl_depth - 1)
            if tpl_depth == 0:
                break
            cur_val.append(ch2)
            i += 2
            continue
        if ch2 == "[[":
            lnk_depth += 1
            cur_val.append(ch2)
            i += 2
            continue
        if ch2 == "]]":
            lnk_depth = max(0, lnk_depth - 1)
            cur_val.append(ch2)
            i += 2
            continue

        if block[i] == "|" and tpl_depth == 1 and lnk_depth == 0:
            if cur_key is not None:
                fields[cur_key] = "".join(cur_val).strip()
            # Read key up to '='
            eq_idx = block.find("=", i + 1)
            nl_idx = block.find("\n", i + 1)
            if eq_idx != -1 and (nl_idx == -1 or eq_idx < nl_idx or "=" in block[i + 1 : eq_idx + 1]):
                # Ensure no '{{' or '[[' before '='
                candidate_key = block[i + 1 : eq_idx].strip()
                if re.match(r"^[A-Za-z0-9_ ]+$", candidate_key):
                    cur_key = candidate_key
                    cur_val = []
                    i = eq_idx + 1
                    continue
        cur_val.append(block[i])
        i += 1

    if cur_key is not None:
        fields[cur_key] = "".join(cur_val).strip()

    return fields


def classify_relative_label(raw_label: str) -> tuple[str, str]:
    """Return (category, clean_label) from a Relatives parenthetical like 'mother, deceased'."""
    parts = [p.strip() for p in re.split(r"[,;/]", raw_label) if p.strip()]
    filtered = [p for p in parts if p.lower() not in {"deceased", "presumably deceased", "status unknown", "missing", "imprisoned", "alive", "unknown"}]
    label = ", ".join(filtered) if filtered else raw_label.strip()
    label = re.sub(r"\s+", " ", label).strip()
    low = label.lower()

    if any(k in low for k in ["wife", "husband", "spouse", "fiancé", "fiancée", "ex-wife", "ex-husband", "lover", "boyfriend", "girlfriend"]):
        return "romantic", label or "spouse"
    if any(k in low for k in ["mentor", "creator", "creation", "template", "genetic template", "host"]):
        if "clone" in low:
            return "familial", label
        return "mentorship", label
    return "familial", label or "relative"


def parse_relatives(raw_rel: str) -> list[tuple[str, str, str]]:
    """Return list of (target_wiki_title, category, label)."""
    if not raw_rel:
        return []
    cleaned = RE_COMMENT.sub("", raw_rel)
    cleaned = RE_REF_FULL.sub("", cleaned)
    cleaned = RE_REF_SELF.sub("", cleaned)
    cleaned = RE_BR.sub("\n", cleaned)
    results = []
    for line in cleaned.splitlines():
        line = line.strip(" ;,*•\t")
        if not line:
            continue
        # Match [[Target|Display]] (label) or [[Target]] (label)
        for m in re.finditer(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]\s*(?:\(([^)]+)\))?", line):
            target = m.group(1).strip()
            if target.startswith(":") or target.startswith("Category:") or target.startswith("File:"):
                continue
            raw_label = (m.group(3) or "relative").strip()
            cat, clean_lbl = classify_relative_label(raw_label)
            results.append((target, cat, clean_lbl))
    return results


def parse_affiliations(raw_aff: str) -> list[dict]:
    if not raw_aff:
        return []
    cleaned = RE_COMMENT.sub("", raw_aff)
    cleaned = RE_REF_FULL.sub("", cleaned)
    cleaned = RE_REF_SELF.sub("", cleaned)
    cleaned = RE_BR.sub("\n", cleaned)
    cleaned = strip_templates(cleaned)

    affs = []
    seen = set()
    former_mode = False
    for line in cleaned.splitlines():
        low = line.lower()
        if "formerly" in low or "former " in low:
            former_mode = True
        for m in RE_LINK.finditer(line):
            target = m.group(1).strip()
            display = (m.group(2) or target).strip()
            if target.startswith(":") or target.startswith("Category:") or target.startswith("File:"):
                continue
            # Normalize display name
            name = re.sub(r"\s*\([^()]+\)$", "", display).strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            affs.append({
                "wikiTitle": target,
                "name": name,
                "former": former_mode,
            })
    return affs


RE_WIKI_MEDIA_LINE = re.compile(
    r"^\s*(?:\[\[(?:File|Image):.*|(?:left|right|center|none|thumb|thumbnail|frameless|\d+px)\|[^\n]*)\s*$",
    re.I | re.M,
)


def parse_list_field(raw_val: str, max_items: int = 15) -> list[str]:
    if not raw_val:
        return []
    cleaned = RE_WIKI_MEDIA_LINE.sub("", raw_val)
    txt = clean_wikitext(cleaned, keep_links=False)
    items = []
    for part in re.split(r"[\n;]+", txt):
        p = re.sub(r"^(?:left|right|center|thumb|thumbnail|\d+px)\|", "", part, flags=re.I).strip(" ,•*\t-")
        if not p or p.lower().startswith("see ") or p.lower().startswith("file:") or p.lower().startswith("image:"):
            continue
        if len(p) > 220:
            p = p[:217].rstrip() + "..."
        items.append(p)
    return items[:max_items]


def clean_vital_value(raw_val: str) -> str:
    if not raw_val:
        return ""
    txt = re.sub(r"\s+", " ", clean_wikitext(raw_val, keep_links=False)).strip(" ,;•*\t")
    if txt.lower() in {"unknown", "n/a", "none", "-", "|", "various", "variable"}:
        return ""
    return txt[:80]


def clean_prose_block(raw_val: str, max_chars: int = 520) -> str:
    if not raw_val:
        return ""
    cleaned = RE_WIKI_MEDIA_LINE.sub("", raw_val)
    txt = clean_wikitext(cleaned, keep_links=False)
    lines = []
    for line in txt.splitlines():
        s = re.sub(r"^(?:left|right|center|thumb|thumbnail|\d+px)\|", "", line, flags=re.I).strip(" *•\t")
        if not s or s.lower().startswith("file:") or s.lower().startswith("image:"):
            continue
        lines.append(s)
    joined = "\n".join(lines).strip()
    if len(joined) > max_chars:
        joined = joined[: max_chars - 3].rstrip() + "..."
    return joined


def extract_prose_relations(
    source_title: str,
    prose_wikitext: str,
    resolve_title,
) -> list[tuple[str, str, str, str]]:
    """
    Scan Overview + History + Personality + Notes for sentences mentioning
    other Prime Earth characters alongside explicit relationship keywords.
    Returns list of (target_title, category, label, evidence_sentence).
    """
    if not prose_wikitext:
        return []
    cleaned = clean_wikitext(prose_wikitext, keep_links=True)
    # Split into sentences cleanly without breaking inside [[...]]
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z\['\"])", cleaned)
    found: list[tuple[str, str, str, str]] = []
    for sent in sentences[:320]:  # generous sentence scan across Overview & History
        links = list(RE_LINK.finditer(sent))
        if not links:
            continue
        plain_sent = RE_LINK.sub(lambda m: m.group(2) or m.group(1), sent)
        plain_sent = re.sub(r"\s+", " ", plain_sent).strip()
        if len(plain_sent) > 280:
            plain_sent = plain_sent[:277] + "..."

        # Find keyword match and match position so only nearby links in the sentence are bound
        matched_rule = None
        for cat, label, pat, _ in RELATION_RULES:
            km = pat.search(sent)
            if km:
                matched_rule = (cat, label, km.start(), km.end())
                break  # strongest/most specific rule per sentence

        if not matched_rule:
            continue

        cat, label, k_start, k_end = matched_rule
        nearby_links: list[tuple[int, str]] = []
        for lm in links:
            raw_target = lm.group(1).strip()
            canon = resolve_title(raw_target)
            if not canon or canon == source_title:
                continue
            dist = 0
            if lm.end() < k_start:
                dist = k_start - lm.end()
            elif lm.start() > k_end:
                dist = lm.start() - k_end
            # Require prose keyword proximity when multiple characters appear in long sentences
            if len(sent) > 120 and dist > 95:
                continue
            nearby_links.append((dist, canon))

        if nearby_links:
            nearby_links.sort(key=lambda item: item[0])
            seen_targets: set[str] = set()
            for _d, canon in nearby_links[:2]:
                if canon not in seen_targets:
                    seen_targets.add(canon)
                    found.append((canon, cat, label, plain_sent))
    return found


def extract_first_year(first_str: str) -> int | None:
    # Look for a 4-digit year in categories or First field if present
    m = re.search(r"\b(19[3-9]\d|20[0-2]\d)\b", first_str or "")
    return int(m.group(1)) if m else None


def _louvain_partition(node_ids: list[str], adj_w: dict[str, dict[str, float]], gamma: float = 1.65) -> list[list[str]]:
    """Deterministic multi-level Louvain modularity community detection in pure Python."""
    if len(node_ids) <= 4:
        return [list(node_ids)]

    # Initialize singleton communities
    super_members: list[list[str]] = [[nid] for nid in node_ids]
    idx_of = {nid: i for i, nid in enumerate(node_ids)}
    m_cur = len(node_ids)
    s_adj: list[dict[int, float]] = [defaultdict(float) for _ in range(m_cur)]
    total_w = 0.0
    for u in node_ids:
        iu = idx_of[u]
        for v, w in adj_w.get(u, {}).items():
            iv = idx_of.get(v)
            if iv is not None and iv != iu and w > 0:
                s_adj[iu][iv] += w
                total_w += w
    if total_w <= 0.0:
        return [list(node_ids)]

    for _level in range(4):
        n_cur = len(s_adj)
        two_m = sum(sum(nbrs.values()) for nbrs in s_adj)
        if two_m <= 0.0 or n_cur <= 2:
            break
        k = [sum(s_adj[i].values()) for i in range(n_cur)]
        comm = list(range(n_cur))
        sigma_tot = list(k)
        order = sorted(range(n_cur), key=lambda i: (-k[i], i))

        for _sweep in range(14):
            moved = 0
            for i in order:
                ki = k[i]
                if ki <= 0:
                    continue
                cur_c = comm[i]
                k_in: dict[int, float] = defaultdict(float)
                for j, w in s_adj[i].items():
                    if j != i:
                        k_in[comm[j]] += w
                sigma_tot[cur_c] -= ki
                best_c = cur_c
                best_score = k_in.get(cur_c, 0.0) - gamma * ki * sigma_tot[cur_c] / two_m
                for cand_c, w_in in sorted(k_in.items()):
                    score = w_in - gamma * ki * sigma_tot[cand_c] / two_m
                    if score > best_score + 1e-12 or (abs(score - best_score) <= 1e-12 and cand_c < best_c):
                        best_score = score
                        best_c = cand_c
                comm[i] = best_c
                sigma_tot[best_c] += ki
                if best_c != cur_c:
                    moved += 1
            if moved == 0:
                break

        # Aggregate communities into super-nodes for next level
        groups: dict[int, list[int]] = defaultdict(list)
        for i, c in enumerate(comm):
            groups[c].append(i)
        if len(groups) == n_cur:
            break

        new_map: dict[int, int] = {}
        new_members: list[list[str]] = []
        for new_idx, (_c, old_nodes) in enumerate(sorted(groups.items(), key=lambda kv: -len(kv[1]))):
            merged: list[str] = []
            for oi in old_nodes:
                new_map[oi] = new_idx
                merged.extend(super_members[oi])
            new_members.append(merged)

        new_adj: list[dict[int, float]] = [defaultdict(float) for _ in range(len(new_members))]
        for i in range(n_cur):
            ci = new_map[i]
            for j, w in s_adj[i].items():
                cj = new_map[j]
                if ci != cj:
                    new_adj[ci][cj] += w
        super_members = new_members
        s_adj = new_adj

    super_members.sort(key=len, reverse=True)
    return super_members


def _e_means(
    X,
    k: int,
    epochs: int = 8,
    seed: int = 42,
    sample_weight=None,
):
    """
    Exact e-means clustering (Bessa et al., 2026 — "e-means: outperforming k-means"):
    - Uniform random centroid initialization without replacement; N_j = 1e-10, S_j = N_j * c_j
    - Fitted scaling laws (Table 2, Eq. 6 & Eq. 7) for mini-batch size B and peak EMA step alpha_0
    - Cosine-annealed step size alpha(t) decaying from alpha_0 down to 0.1 * alpha_0 (Eq. 5)
    - Mini-batch EMA accumulator updates (Eq. 2-4): c_j = S_j / N_j
    - Dead cluster revival every 5 batches via BF16-epsilon donor splitting (Appendix H.1, Eq. 8)
    - Last-epoch-mean finalization (Section 3.2 / Algorithm 1 line 11)
    """
    import numpy as np

    X_arr = np.asarray(X, dtype=np.float32)
    n, d = X_arr.shape
    k = max(1, min(int(k), n))
    if k <= 1 or n <= 1:
        labels = np.zeros(n, dtype=np.int32)
        centroids = np.mean(X_arr, axis=0, keepdims=True).astype(np.float32)
        return labels, centroids

    rng = np.random.default_rng(seed)
    weights = (
        np.asarray(sample_weight, dtype=np.float32)
        if sample_weight is not None
        else np.ones(n, dtype=np.float32)
    )

    # Batch law (Eq. 7 & Table 2): B = 0.035 * k^0.13 * n^0.88 * T^0.81 rounded to nearest power of 2
    b_raw = 0.035 * (k ** 0.13) * (n ** 0.88) * (epochs ** 0.81)
    b_pow2 = 1 << max(0, int(round(math.log2(max(1.0, b_raw)))))
    # Clamp ceiling so even sub-1e5 graph subsets run at least 4 mini-batches per epoch for cosine decay & revival
    max_b = max(32, n // 4) if n >= 128 else max(8, n // 2)
    batch_size = min(n, max(min(n, 32), min(b_pow2, max_b)))
    batch_size = max(1, min(batch_size, n))

    # Decay law (Eq. 6 & Table 2): alpha_0 = min(0.824 * k^-0.46 * B^0.90 * n^-0.45 * T^-0.11, 1.0)
    alpha_0 = min(
        1.0,
        0.824
        * (k ** -0.46)
        * (batch_size ** 0.90)
        * (n ** -0.45)
        * (epochs ** -0.11),
    )

    batches_per_epoch = max(1, n // batch_size)
    total_steps = max(1, epochs * batches_per_epoch)

    # 1. Random initialization without replacement (Algorithm 1 lines 1-2)
    init_idx = rng.choice(n, size=k, replace=False)
    centroids_init = X_arr[init_idx].astype(np.float64)
    N_acc = np.full(k, 1e-10, dtype=np.float64)
    S_acc = centroids_init * N_acc[:, None]

    # Alternating BF16-epsilon split perturbation [1 + delta, 1 - delta, ...] (Eq. 8)
    delta = 2.0 ** -7
    alt_plus = np.where((np.arange(d) % 2) == 0, 1.0 + delta, 1.0 - delta).astype(np.float64)
    alt_minus = np.where((np.arange(d) % 2) == 0, 1.0 - delta, 1.0 + delta).astype(np.float64)

    x_sq_all = np.einsum("ij,ij->i", X_arr, X_arr)
    eps_floor = 0.1
    tau = 0.1
    t_step = 0

    for _ep in range(epochs):
        perm = rng.permutation(n)
        for b_idx in range(batches_per_epoch):
            start = b_idx * batch_size
            end = n if (b_idx + 1 == batches_per_epoch) else (start + batch_size)
            batch_ids = perm[start:end]
            xb = X_arr[batch_ids]
            wb = weights[batch_ids]

            # Cosine-annealed step alpha(t) (Eq. 5)
            alpha_t = alpha_0 * (
                eps_floor + (1.0 - eps_floor) * 0.5 * (1.0 + math.cos(math.pi * t_step / total_steps))
            )
            gamma = 1.0 - alpha_t
            t_step += 1

            # Read centroids c_j = S_j / N_j (Eq. 4) & assign nearest cluster (Eq. 9-10)
            C = (S_acc / np.maximum(N_acc, 1e-12)[:, None]).astype(np.float32)
            c_sq = np.einsum("jk,jk->j", C, C)
            dists = c_sq[None, :] - 2.0 * (xb @ C.T)
            assign = np.argmin(dists, axis=1)

            # Mini-batch EMA update (Eq. 2 & Eq. 3)
            n_j = np.bincount(assign, weights=wb, minlength=k).astype(np.float64)
            s_j = np.zeros((k, d), dtype=np.float64)
            np.add.at(s_j, assign, xb.astype(np.float64) * wb[:, None])

            N_acc = gamma * N_acc + (1.0 - gamma) * n_j
            S_acc = gamma * S_acc + (1.0 - gamma) * s_j

            # Dead cluster revival every 5 batches (Section 3.1 & Appendix H.1)
            if t_step % 5 == 0:
                mean_N = float(np.mean(N_acc))
                dead_mask = N_acc < (tau * mean_N)
                if np.any(dead_mask):
                    dead_indices = np.flatnonzero(dead_mask)
                    live_indices = np.flatnonzero(~dead_mask)
                    live_probs = N_acc[live_indices]
                    pos_count = int(np.count_nonzero(live_probs > 0.0))
                    prob_sum = float(np.sum(live_probs))
                    if pos_count > 0 and prob_sum > 0.0:
                        live_probs = live_probs / prob_sum
                        n_revive = min(len(dead_indices), pos_count)
                        donors = rng.choice(live_indices, size=n_revive, replace=False, p=live_probs)
                        for di, dj in zip(dead_indices[:n_revive], donors):
                            donor_N = N_acc[dj]
                            donor_c = S_acc[dj] / max(donor_N, 1e-12)
                            half_N = donor_N * 0.5
                            N_acc[di] = half_N
                            N_acc[dj] = half_N
                            S_acc[di] = (donor_c * alt_plus) * half_N
                            S_acc[dj] = (donor_c * alt_minus) * half_N

    # Last-epoch-mean finalization (Section 3.2, Algorithm 1 line 11)
    C_final = (S_acc / np.maximum(N_acc, 1e-12)[:, None]).astype(np.float32)
    c_sq_final = np.einsum("jk,jk->j", C_final, C_final)
    all_dists = x_sq_all[:, None] + c_sq_final[None, :] - 2.0 * (X_arr @ C_final.T)
    final_labels = np.argmin(all_dists, axis=1).astype(np.int32)

    final_counts = np.bincount(final_labels, weights=weights, minlength=k).astype(np.float64)
    final_sums = np.zeros((k, d), dtype=np.float64)
    np.add.at(final_sums, final_labels, X_arr.astype(np.float64) * weights[:, None])
    final_centroids = np.where(
        final_counts[:, None] > 0.0,
        final_sums / np.maximum(final_counts, 1e-12)[:, None],
        C_final.astype(np.float64),
    ).astype(np.float32)

    return final_labels, final_centroids


def compute_precomputed_layout(
    nodes: list[dict],
    edges: list[dict],
    orgs: list[dict],
    mention_pairs: dict[tuple[str, str], float] | None = None,
) -> list[dict]:
    """
    High-dimensional Spectral Mention Manifold + compact 3D constellation layout:
    - Combines curated relationships, 109k+ wiki article mentions, and team affiliations in 48D SVD space
    - Pulls related & co-mentioned characters into tight, legible storyline clusters (no 17k-unit scatter)
    - Computes 3D coordinates (x, y, z) so crossing relationship webs separate cleanly in depth
    """
    import hashlib
    import numpy as np
    import scipy.sparse as sp
    from sklearn.decomposition import TruncatedSVD
    from sklearn.preprocessing import normalize

    node_by_id = {n["id"]: n for n in nodes}
    cat_weights = {
        "familial": 4.0,
        "romantic": 3.4,
        "mentorship": 2.4,
        "friendship": 1.8,
        "rivalry": 0.75,
        "other": 1.0,
    }

    edge_ideal_len = {
        "familial": 66.0,
        "romantic": 70.0,
        "mentorship": 90.0,
        "friendship": 108.0,
        "rivalry": 142.0,
        "other": 105.0,
    }
    edge_spring_k = {
        "familial": 0.28,
        "romantic": 0.25,
        "mentorship": 0.19,
        "friendship": 0.14,
        "rivalry": 0.08,
        "other": 0.12,
    }

    adj_w: dict[str, dict[str, float]] = defaultdict(dict)
    adj_list: dict[str, list[str]] = defaultdict(list)
    for e in edges:
        s, t = e["source"], e["target"]
        if s not in node_by_id or t not in node_by_id or s == t:
            continue
        w = cat_weights.get(e.get("category", "other"), 1.0)
        if t not in adj_w[s]:
            adj_list[s].append(t)
            adj_list[t].append(s)
        adj_w[s][t] = max(adj_w[s].get(t, 0.0), w)
        adj_w[t][s] = max(adj_w[t].get(s, 0.0), w)

    # High-Dimensional 48D Spectral Mention + Graph + Team Manifold (TruncatedSVD)
    N = len(nodes)
    idx_of = {n["id"]: i for i, n in enumerate(nodes)}
    m_rows: list[int] = []
    m_cols: list[int] = []
    m_vals: list[float] = []

    for e in edges:
        si = idx_of.get(e["source"])
        ti = idx_of.get(e["target"])
        if si is None or ti is None or si == ti:
            continue
        w = cat_weights.get(e.get("category", "other"), 1.0) * 1.4
        m_rows.extend((si, ti))
        m_cols.extend((ti, si))
        m_vals.extend((w, w))

    if mention_pairs:
        for (u_id, v_id), mw in mention_pairs.items():
            si = idx_of.get(u_id)
            ti = idx_of.get(v_id)
            if si is None or ti is None or si == ti:
                continue
            w = min(4.2, mw)
            m_rows.extend((si, ti))
            m_cols.extend((ti, si))
            m_vals.extend((w, w))

    # Connect team members gently in semantic matrix via top 2 anchors so teams align in 48D
    team_buckets_svd: dict[str, list[str]] = defaultdict(list)
    for n in nodes:
        for aff in n.get("affiliations", []):
            tname = aff.get("name", "")
            if tname and tname not in {"Earth", "Prime Earth", "New Earth", "United States of America"}:
                team_buckets_svd[tname].append(n["id"])
    for _tname, members in team_buckets_svd.items():
        if len(members) < 2:
            continue
        members_sorted = sorted(members, key=lambda cid: -node_by_id[cid]["degree"])
        hub = idx_of[members_sorted[0]]
        tw = 1.6 / math.sqrt(min(25, len(members_sorted)))
        for cid in members_sorted[1:45]:
            ci = idx_of[cid]
            m_rows.extend((ci, hub))
            m_cols.extend((hub, ci))
            m_vals.extend((tw, tw))

    fof_edges: list[tuple[str, str, float]] = []
    if N > 8 and m_rows:
        M_mat = sp.csr_matrix((m_vals, (m_rows, m_cols)), shape=(N, N), dtype=np.float32)

        # Compute 2-hop Adamic-Adar Friend-of-Friend & Co-Mention Affinity: sum_{w in N(u)&N(v)} w_uw*w_wv / log1p(deg(w))
        deg_rel = np.asarray(M_mat.sum(axis=1)).ravel()
        inv_log_arr = np.zeros(N, dtype=np.float32)
        nz_mask = deg_rel > 0.1
        inv_log_arr[nz_mask] = 1.0 / np.log1p(deg_rel[nz_mask])
        AA_mat = (M_mat @ sp.diags(inv_log_arr) @ M_mat).tocsr()
        AA_mat.setdiag(0.0)
        AA_mat.eliminate_zeros()

        # Keep top-8 non-direct 2-hop Friends-of-Friends per character so triads/co-related neighbors cluster cleanly
        seen_fof: dict[tuple[int, int], float] = {}
        direct_adj_idx: list[set[int]] = [set(idx_of[nbr] for nbr in adj_w.get(n["id"], ())) for n in nodes]
        indptr = AA_mat.indptr
        indices = AA_mat.indices
        data = AA_mat.data
        for ui in range(N):
            start, end = indptr[ui], indptr[ui + 1]
            if start >= end:
                continue
            row_idx = indices[start:end]
            row_val = data[start:end]
            # Filter non-direct neighbors with meaningful shared-bridge score
            cands = []
            u_direct = direct_adj_idx[ui]
            for pos_k in range(len(row_idx)):
                vi = int(row_idx[pos_k])
                val = float(row_val[pos_k])
                if val >= 0.36 and vi != ui and vi not in u_direct:
                    cands.append((val, vi))
            if not cands:
                continue
            cands.sort(reverse=True)
            for val, vi in cands[:8]:
                pair = (ui, vi) if ui < vi else (vi, ui)
                w_norm = min(2.4, val * 0.48)
                if w_norm > seen_fof.get(pair, 0.0):
                    seen_fof[pair] = w_norm

        fof_rows: list[int] = []
        fof_cols: list[int] = []
        fof_vals: list[float] = []
        for (ui, vi), fw in seen_fof.items():
            uid = nodes[ui]["id"]
            vid = nodes[vi]["id"]
            fof_edges.append((uid, vid, fw))
            adj_w[uid][vid] = max(adj_w[uid].get(vid, 0.0), fw * 0.78)
            adj_w[vid][uid] = max(adj_w[vid].get(uid, 0.0), fw * 0.78)
            fof_rows.extend((ui, vi))
            fof_cols.extend((vi, ui))
            fof_vals.extend((fw * 0.5, fw * 0.5))

        if fof_rows:
            M_mat = M_mat + sp.csr_matrix((fof_vals, (fof_rows, fof_cols)), shape=(N, N), dtype=np.float32)

        M_mat = M_mat + sp.diags(np.ones(N, dtype=np.float32) * 1.5)
        m_deg = np.asarray(M_mat.sum(axis=1)).ravel()
        d_inv = sp.diags(np.power(np.maximum(m_deg, 1e-6), -0.5).astype(np.float32))
        P_1hop = d_inv @ M_mat @ d_inv
        # Explicit 2-hop normalized diffusion operator (I + 0.85*P + 0.65*P^2) for 2-hop e-means embeddings
        P_2hop = (P_1hop @ P_1hop).tocsr()
        M_diffused = sp.identity(N, dtype=np.float32, format="csr") * 1.15 + P_1hop * 0.85 + P_2hop * 0.65
        n_comp = min(48, N - 2)
        svd = TruncatedSVD(n_components=n_comp, n_iter=7, random_state=42)
        svd_raw = svd.fit_transform(M_diffused)
        svd_emb = normalize(svd_raw)
    else:
        svd_raw = np.zeros((N, 4), dtype=np.float32)
        svd_emb = np.zeros((N, 4), dtype=np.float32)

    # Assign 3D depth Z coordinate from high-dimensional spectral axes (components 2, 3, 4)
    z_raw = np.zeros(N, dtype=np.float32)
    if svd_emb.shape[1] >= 4:
        z_raw = svd_emb[:, 2] * 0.65 + svd_emb[:, 3] * 0.35
    elif svd_emb.shape[1] >= 3:
        z_raw = svd_emb[:, 2]
    z_std = float(np.std(z_raw)) or 1.0
    for i, n in enumerate(nodes):
        norm_z = max(-2.2, min(2.2, float(z_raw[i]) / z_std))
        # Slightly elevate high-degree hubs forward along depth so main anchors stand out in 3D
        hub_bias = min(140.0, math.sqrt(max(0, n.get("degree", 0))) * 11.0)
        n["z"] = round(norm_z * 260.0 + hub_bias - 40.0, 1)

    placed_hub_vecs: list[np.ndarray] = []
    placed_hub_coords: list[tuple[float, float, str]] = []  # (x, y, clusterColor)
    placed_hub_mat: np.ndarray | None = None

    def find_semantic_anchor(cid: str, min_sim: float = 0.42) -> tuple[float, float, str] | None:
        nonlocal placed_hub_mat
        if not placed_hub_vecs:
            return None
        if placed_hub_mat is None or placed_hub_mat.shape[0] != len(placed_hub_vecs):
            placed_hub_mat = np.vstack(placed_hub_vecs)
        vec = svd_emb[idx_of[cid]]
        sims = placed_hub_mat @ vec
        best_i = int(np.argmax(sims))
        if float(sims[best_i]) >= min_sim:
            return placed_hub_coords[best_i]
        return None

    def det_jitter(cid: str, salt: str) -> float:
        h = hashlib.md5(f"{cid}|{salt}".encode("utf-8")).digest()
        return (int.from_bytes(h[:4], "little") / 0xFFFFFFFF) - 0.5

    # 1. Discover true connected components
    visited: set[str] = set()
    components: list[list[str]] = []
    isolated: list[str] = []

    for n in nodes:
        nid = n["id"]
        if nid in visited:
            continue
        if not adj_list[nid]:
            visited.add(nid)
            isolated.append(nid)
            continue
        comp: list[str] = []
        queue = [nid]
        visited.add(nid)
        while queue:
            cur = queue.pop(0)
            comp.append(cur)
            for nxt in adj_list[cur]:
                if nxt not in visited:
                    visited.add(nxt)
                    queue.append(nxt)
        comp.sort(key=lambda cid: -node_by_id[cid]["degree"])
        components.append(comp)

    components.sort(key=len, reverse=True)
    golden = math.pi * (3 - math.sqrt(5))

    def hsl_hex(h_deg: float, sat: float = 0.84, light: float = 0.61) -> str:
        r, g, b = colorsys.hls_to_rgb((h_deg % 360.0) / 360.0, light, sat)
        return f"#{int(round(r * 255)):02x}{int(round(g * 255)):02x}{int(round(b * 255)):02x}"

    # Curated 20-hue vivid spectrum rotated evenly around the wheel so related/common groups share exact hues
    GROUP_PALETTE_SIZE = 20

    def group_hue_color(idx: int) -> str:
        # Cycle smoothly across 20 visually distinct vivid hues starting from sky-cyan (198 deg)
        slot = idx % GROUP_PALETTE_SIZE
        h = (198.0 + slot * (360.0 / GROUP_PALETTE_SIZE) * 7.0) % 360.0
        light = 0.65 if 225.0 <= h <= 275.0 else (0.58 if 45.0 <= h <= 95.0 else 0.61)
        return hsl_hex(h, 0.86, light)

    def split_fine_communities(node_subset: list[str], target_max: int = 16) -> list[list[str]]:
        """Recursively refine modularity communities down to minute, precise 3..16-node sub-groups."""
        res = _louvain_partition(node_subset, adj_w, gamma=3.1)
        refined: list[list[str]] = []
        for sc in res:
            if len(sc) > target_max:
                sc_set = set(sc)
                sub_adj = {u: {v: w for v, w in adj_w[u].items() if v in sc_set} for u in sc}
                pass2 = _louvain_partition(sc, sub_adj, gamma=4.6)
                for sc2 in pass2:
                    if len(sc2) > target_max + 4:
                        sc2_set = set(sc2)
                        sub_adj2 = {u: {v: w for v, w in adj_w[u].items() if v in sc2_set} for u in sc2}
                        refined.extend(_louvain_partition(sc2, sub_adj2, gamma=6.2))
                    else:
                        refined.append(sc2)
            else:
                refined.append(sc)

        big = [g for g in refined if len(g) >= 3]
        tiny = [g for g in refined if len(g) < 3]
        if big and tiny:
            owner: dict[str, int] = {}
            for gi, g in enumerate(big):
                for nid in g:
                    owner[nid] = gi
            for tg in tiny:
                for nid in tg:
                    best_g = 0
                    best_w = -1.0
                    for nbr, w in adj_w.get(nid, {}).items():
                        gi = owner.get(nbr)
                        if gi is not None and w > best_w:
                            best_w = w
                            best_g = gi
                    big[best_g].append(nid)
                    owner[nid] = best_g
            refined = big

        refined.sort(key=len, reverse=True)
        return refined

    def build_macro_and_fine_groups(comp_ids: list[str]) -> tuple[list[list[str]], list[int], list[list[str]]]:
        """Cluster 2-hop normalized embeddings using 2-stage e-means (EMA mini-batch clustering) + neighbor coherence smoothing."""
        n_c = len(comp_ids)
        if n_c <= 20:
            return [list(comp_ids)], [0], [list(comp_ids)]

        comp_vecs = np.asarray([svd_emb[idx_of[cid]] for cid in comp_ids], dtype=np.float32)
        deg_weights = np.asarray([1.0 + 0.35 * math.log1p(node_by_id[cid].get("degree", 0)) for cid in comp_ids], dtype=np.float32)

        k_macro = min(22, max(6, int(round(math.sqrt(n_c / 24.0)))))
        # Run 2 seeds of e-means (12 epochs each) and keep the lowest weighted distortion
        best_labels = None
        best_inertia = float("inf")
        for s_try in (42, 137):
            cand_labels, cand_centroids = _e_means(
                comp_vecs, k=k_macro, epochs=12, seed=s_try, sample_weight=deg_weights
            )
            diff = comp_vecs - cand_centroids[cand_labels]
            inertia = float(np.sum(deg_weights * np.einsum("ij,ij->i", diff, diff)))
            if inertia < best_inertia:
                best_inertia = inertia
                best_labels = cand_labels
        labels_macro = best_labels if best_labels is not None else np.zeros(n_c, dtype=np.int32)

        # Gentle 1-hop + 2-hop neighbor majority smoothing so tightly bonded pairs stay in the same e-means cluster
        owner_map = {cid: int(labels_macro[i]) for i, cid in enumerate(comp_ids)}
        for cid in comp_ids:
            nbrs = adj_w.get(cid, {})
            if not nbrs:
                continue
            cur_c = owner_map[cid]
            scores: Counter[int] = Counter()
            tot_w = 0.0
            for nbr, w in nbrs.items():
                nc = owner_map.get(nbr)
                if nc is not None:
                    scores[nc] += w
                    tot_w += w
            if scores:
                top_c, top_w = scores.most_common(1)[0]
                if top_c != cur_c and top_w > tot_w * 0.62 and scores.get(cur_c, 0.0) < top_w * 0.45:
                    owner_map[cid] = top_c

        raw_macro_map: dict[int, list[str]] = defaultdict(list)
        for cid in comp_ids:
            raw_macro_map[owner_map[cid]].append(cid)
        major = sorted((g for g in raw_macro_map.values() if len(g) >= 8), key=len, reverse=True)
        small = [g for g in raw_macro_map.values() if len(g) < 8]
        if not major:
            major = sorted(raw_macro_map.values(), key=len, reverse=True)
        elif small:
            m_owner = {cid: mi for mi, g in enumerate(major) for cid in g}
            centroids = np.vstack([normalize(np.mean([svd_emb[idx_of[cid]] for cid in g], axis=0, keepdims=True))[0] for g in major])
            for sg in small:
                for cid in sg:
                    best_mi = None
                    best_w = -1.0
                    for nbr, w in adj_w.get(cid, {}).items():
                        mi = m_owner.get(nbr)
                        if mi is not None and w > best_w:
                            best_w = w
                            best_mi = mi
                    if best_mi is None:
                        best_mi = int(np.argmax(centroids @ svd_emb[idx_of[cid]]))
                    major[best_mi].append(cid)
                    m_owner[cid] = best_mi

        major.sort(key=len, reverse=True)

        # Stage 2: Sub-cluster each macro galaxy in 48-D 2-hop space via local e-means
        fine_comms: list[list[str]] = []
        fine_macro_idx: list[int] = []
        for mi, m_nodes in enumerate(major):
            m_len = len(m_nodes)
            if m_len <= 20:
                fine_comms.append(m_nodes)
                fine_macro_idx.append(mi)
                continue

            k_sub = min(26, max(2, min(max(2, m_len // 8), int(round(m_len / 16.0)))))
            if k_sub >= m_len - 1:
                fine_comms.append(m_nodes)
                fine_macro_idx.append(mi)
                continue

            m_vecs = np.asarray([svd_emb[idx_of[cid]] for cid in m_nodes], dtype=np.float32)
            sub_labels, _ = _e_means(m_vecs, k=k_sub, epochs=6, seed=42 + mi)
            sub_buckets: dict[int, list[str]] = defaultdict(list)
            for idx_node, lbl in enumerate(sub_labels):
                sub_buckets[int(lbl)].append(m_nodes[idx_node])

            big_l = sorted((g for g in sub_buckets.values() if len(g) >= 3), key=len, reverse=True)
            tiny_l = [g for g in sub_buckets.values() if len(g) < 3]
            if big_l and tiny_l:
                own_l = {nid: gi for gi, g in enumerate(big_l) for nid in g}
                sub_centroids = np.vstack([np.mean([svd_emb[idx_of[cid]] for cid in g], axis=0) for g in big_l])
                for tg in tiny_l:
                    for nid in tg:
                        best_g = None
                        best_w = -1.0
                        for nbr, w in adj_w.get(nid, {}).items():
                            gi = own_l.get(nbr)
                            if gi is not None and w > best_w:
                                best_w = w
                                best_g = gi
                        if best_g is None:
                            best_g = int(np.argmax(sub_centroids @ svd_emb[idx_of[nid]]))
                        big_l[best_g].append(nid)
                        own_l[nid] = best_g
                refined_local = big_l
            else:
                refined_local = sorted(sub_buckets.values(), key=len, reverse=True)

            for fg in refined_local:
                fine_comms.append(fg)
                fine_macro_idx.append(mi)

        return fine_comms, fine_macro_idx, major

    clusters_meta: list[dict] = []
    aff_color_map: dict[str, str] = {}

    used_macro_names: set[str] = set()

    def make_unique_cluster_label(ids: list[str], top_id: str) -> str:
        top_name = node_by_id[top_id]["name"]
        # Pick top co-anchor with a different base name
        ranked_ids = sorted(ids, key=lambda cid: (-node_by_id[cid]["degree"], cid))
        co_anchor = next((node_by_id[cid]["name"] for cid in ranked_ids if node_by_id[cid]["name"] != top_name), "")

        univ_counts: Counter[str] = Counter()
        aff_counts: Counter[str] = Counter()
        for cid in ids:
            u = (node_by_id[cid].get("universe") or "").split(";")[0].strip()
            if u and u != "DC Multiverse":
                univ_counts[u] += 1
            for aff in node_by_id[cid].get("affiliations", []):
                an = aff.get("name", "")
                if an and an not in {"Earth", "United States of America", "Prime Earth", "New Earth"}:
                    aff_counts[an] += 1

        dom_univ = univ_counts.most_common(1)[0][0] if univ_counts else ""
        dom_aff = aff_counts.most_common(1)[0][0] if aff_counts else ""

        cands = []
        if dom_univ and dom_aff and dom_aff != top_name:
            cands.append(f"{top_name} · {dom_aff} ({dom_univ})")
        if dom_univ:
            cands.append(f"{top_name} · {dom_univ}")
        if co_anchor and dom_univ:
            cands.append(f"{top_name} & {co_anchor} ({dom_univ})")
        if co_anchor:
            cands.append(f"{top_name} & {co_anchor}")
        if dom_aff:
            cands.append(f"{top_name} · {dom_aff}")
        cands.append(f"{top_name} Galaxy")

        for cand in cands:
            if cand not in used_macro_names:
                used_macro_names.add(cand)
                return cand
        idx_dup = 2
        while f"{cands[0]} #{idx_dup}" in used_macro_names:
            idx_dup += 1
        final_lbl = f"{cands[0]} #{idx_dup}"
        used_macro_names.add(final_lbl)
        return final_lbl

    def simulate_component(
        comp_ids: list[str],
        is_giant: bool,
        comp_idx: int = 0,
        hue_offset: int = 0,
    ) -> tuple[dict[str, list[float]], list[tuple[float, float, float]], int]:
        m = len(comp_ids)
        comp_set = set(comp_ids)
        comp_edges = [e for e in edges if e["source"] in comp_set and e["target"] in comp_set]
        comp_fof = [(u, v, w) for (u, v, w) in fof_edges if u in comp_set and v in comp_set]

        pos: dict[str, list[float]] = {}
        vel: dict[str, list[float]] = {}
        node_comm: dict[str, int] = {}
        communities: list[list[str]] = []
        comm_macro: list[int] = []
        used_macros = 0

        if is_giant and m >= 24:
            communities, comm_macro, macro_groups = build_macro_and_fine_groups(comp_ids)
            used_macros = len(macro_groups)

            # Assign each macro-family a cohesive hue and sector anchor so related sub-clusters share the same color
            macro_colors: list[str] = []
            # Position each macro-family using its 48D SVD spectral projection so connected/co-mentioned groups sit near each other
            raw_mc: list[tuple[float, float]] = []
            for m_nodes in macro_groups:
                idxs = [idx_of[cid] for cid in m_nodes]
                mx0 = float(np.mean(svd_emb[idxs, 0]))
                my0 = float(np.mean(svd_emb[idxs, 1]))
                raw_mc.append((mx0, my0))
            mean_mcx = sum(p[0] for p in raw_mc) / max(1, len(raw_mc))
            mean_mcy = sum(p[1] for p in raw_mc) / max(1, len(raw_mc))
            std_mcx = math.sqrt(sum((p[0] - mean_mcx) ** 2 for p in raw_mc) / max(1, len(raw_mc))) or 1.0
            std_mcy = math.sqrt(sum((p[1] - mean_mcy) ** 2 for p in raw_mc) / max(1, len(raw_mc))) or 1.0

            macro_centers_arr: list[list[float]] = []
            macro_rads: list[float] = []
            for mi, m_nodes in enumerate(macro_groups):
                m_hex = group_hue_color(hue_offset + mi)
                macro_colors.append(m_hex)
                # Map top affiliations of this macro-group to its hue so outer/isolated team clusters match!
                aff_counts: Counter[str] = Counter()
                for cid in m_nodes:
                    for aff in node_by_id[cid].get("affiliations", []):
                        aff_counts[aff["name"]] += 1
                for aff_name, _cnt in aff_counts.most_common(4):
                    if aff_name not in aff_color_map:
                        aff_color_map[aff_name] = m_hex

                nx_m = ((raw_mc[mi][0] - mean_mcx) / std_mcx) * 860.0
                ny_m = ((raw_mc[mi][1] - mean_mcy) / std_mcy) * 640.0
                ang_m = mi * golden
                macro_centers_arr.append([
                    nx_m + math.cos(ang_m) * (140.0 + math.sqrt(mi) * 72.0),
                    ny_m + math.sin(ang_m) * (110.0 + math.sqrt(mi) * 56.0),
                ])
                macro_rads.append(max(130.0, math.sqrt(len(m_nodes)) * 18.0))

            # Separate e-means macro centroids cleanly so each storyline cluster sits in its own readable territory
            num_macros = len(macro_centers_arr)
            for _it_m in range(45):
                for ia in range(num_macros):
                    for ib in range(ia + 1, num_macros):
                        dx = macro_centers_arr[ia][0] - macro_centers_arr[ib][0]
                        dy = macro_centers_arr[ia][1] - macro_centers_arr[ib][1]
                        d = math.hypot(dx, dy) or 1.0
                        min_d = macro_rads[ia] + macro_rads[ib] + 150.0
                        if d < min_d:
                            push = (min_d - d) * 0.28 / d
                            macro_centers_arr[ia][0] += dx * push
                            macro_centers_arr[ia][1] += dy * push
                            macro_centers_arr[ib][0] -= dx * push
                            macro_centers_arr[ib][1] -= dy * push
                for ia in range(num_macros):
                    macro_centers_arr[ia][0] *= 0.985
                    macro_centers_arr[ia][1] *= 0.985
            macro_centers: list[tuple[float, float]] = [(p[0], p[1]) for p in macro_centers_arr]

            sub_counter_by_macro: Counter[int] = Counter()
            for c_idx, comm_nodes in enumerate(communities):
                mi = comm_macro[c_idx]
                local_k = sub_counter_by_macro[mi]
                sub_counter_by_macro[mi] += 1

                mcx, mcy = macro_centers[mi]
                sa = local_k * golden + mi * 0.7
                sr = 0.0 if local_k == 0 else (58.0 + math.sqrt(local_k) * 68.0)
                cx = mcx + sr * 1.15 * math.cos(sa)
                cy = mcy + sr * 0.88 * math.sin(sa)

                comm_sorted = sorted(comm_nodes, key=lambda cid: -node_by_id[cid]["degree"])
                anchor_name = node_by_id[comm_sorted[0]]["name"]
                m_anchor_id = max(macro_groups[mi], key=lambda cid: node_by_id[cid]["degree"])
                m_anchor_name = node_by_id[m_anchor_id]["name"]
                c_color = macro_colors[mi]
                c_id = f"c{comp_idx}-g{mi}-s{c_idx}"
                c_label = f"{m_anchor_name} · {anchor_name}" if anchor_name != m_anchor_name else m_anchor_name

                local_spread = max(18.0, math.sqrt(len(comm_nodes)) * 10.5)
                for j, cid in enumerate(comm_sorted):
                    node_comm[cid] = c_idx
                    node_by_id[cid]["clusterId"] = c_id
                    node_by_id[cid]["clusterName"] = c_label
                    node_by_id[cid]["clusterColor"] = c_color
                    la = j * golden
                    lr = local_spread * math.sqrt((j + 0.5) / max(1, len(comm_nodes)))
                    pos[cid] = [
                        cx + lr * math.cos(la) + det_jitter(cid, "x") * 7.0,
                        cy + lr * math.sin(la) + det_jitter(cid, "y") * 7.0,
                    ]
                    vel[cid] = [0.0, 0.0]
        else:
            spread = max(20.0, math.sqrt(m) * 16.0)
            for j, cid in enumerate(comp_ids):
                node_comm[cid] = 0
                a = j * golden
                r = spread * math.sqrt((j + 0.4) / max(1, m))
                pos[cid] = [
                    r * math.cos(a) + det_jitter(cid, "x") * 6.0,
                    r * math.sin(a) + det_jitter(cid, "y") * 6.0,
                ]
                vel[cid] = [0.0, 0.0]

        iters = 175 if is_giant else (90 if m >= 6 else 45)
        cell = 135.0 if is_giant else 110.0
        cutoff2 = (cell * 1.85) ** 2
        k_repel = 1850.0 if is_giant else 1450.0
        min_sep = 40.0 if is_giant else 38.0
        num_comms = len(communities)

        c_cx = [0.0] * max(1, num_comms)
        c_cy = [0.0] * max(1, num_comms)
        c_rad = [28.0] * max(1, num_comms)

        for it in range(iters):
            alpha = 1.0 - (it / iters) * 0.85
            disp = {cid: [0.0, 0.0] for cid in comp_ids}

            # 1) Balanced compact spacing between fine clusters (preserves short connecting lines while avoiding pileups)
            if is_giant and num_comms > 1:
                c_cell = 340.0
                c_grid: dict[tuple[int, int], list[int]] = defaultdict(list)
                for c_idx, c_list in enumerate(communities):
                    if not c_list:
                        continue
                    sx = sum(pos[cid][0] for cid in c_list)
                    sy = sum(pos[cid][1] for cid in c_list)
                    n_c = len(c_list)
                    c_cx[c_idx] = sx / n_c
                    c_cy[c_idx] = sy / n_c
                    max_local_r = max((math.hypot(pos[cid][0] - c_cx[c_idx], pos[cid][1] - c_cy[c_idx]) for cid in c_list), default=24.0)
                    c_rad[c_idx] = max(26.0, min(115.0, max_local_r + 14.0))
                    c_grid[(int(c_cx[c_idx] // c_cell), int(c_cy[c_idx] // c_cell))].append(c_idx)

                c_push = [[0.0, 0.0] for _ in range(num_comms)]
                for i in range(num_comms):
                    mi = comm_macro[i]
                    gx_i = int(c_cx[i] // c_cell)
                    gy_i = int(c_cy[i] // c_cell)
                    for ox in (-1, 0, 1):
                        for oy in (-1, 0, 1):
                            for j in c_grid.get((gx_i + ox, gy_i + oy), ()):
                                if j <= i:
                                    continue
                                dx = c_cx[i] - c_cx[j]
                                dy = c_cy[i] - c_cy[j]
                                d = math.hypot(dx, dy)
                                if d < 1.0:
                                    dx, dy, d = 1.0, 0.5, 1.12
                                same_macro = mi == comm_macro[j]
                                comm_gap = 78.0 if same_macro else 120.0
                                min_cd = c_rad[i] + c_rad[j] + comm_gap
                                if d < min_cd:
                                    f = (min_cd - d) * 0.34
                                    fx = (dx / d) * f
                                    fy = (dy / d) * f
                                    c_push[i][0] += fx
                                    c_push[i][1] += fy
                                    c_push[j][0] -= fx
                                    c_push[j][1] -= fy

                for c_idx, c_list in enumerate(communities):
                    px_c, py_c = c_push[c_idx]
                    gx_c, gy_c = c_cx[c_idx], c_cy[c_idx]
                    for cid in c_list:
                        disp[cid][0] += px_c - (pos[cid][0] - gx_c) * 0.045
                        disp[cid][1] += py_c - (pos[cid][1] - gy_c) * 0.045

            # 2) Spatial-grid micro pairwise repulsion between individual nodes
            grid: dict[tuple[int, int], list[str]] = defaultdict(list)
            for cid in comp_ids:
                px, py = pos[cid]
                grid[(int(px // cell), int(py // cell))].append(cid)

            for cid in comp_ids:
                px, py = pos[cid]
                gx, gy = int(px // cell), int(py // cell)
                dx_acc, dy_acc = 0.0, 0.0
                for ox in (-1, 0, 1):
                    for oy in (-1, 0, 1):
                        for other in grid.get((gx + ox, gy + oy), ()):
                            if other == cid:
                                continue
                            ox_p, oy_p = pos[other]
                            dx = px - ox_p
                            dy = py - oy_p
                            d2 = dx * dx + dy * dy
                            if d2 < 0.04:
                                dx = 0.5 + det_jitter(cid + other, "dx") * 0.5
                                dy = -0.5 + det_jitter(cid + other, "dy") * 0.5
                                d2 = dx * dx + dy * dy
                            if d2 < cutoff2:
                                d = math.sqrt(d2)
                                deg_sum = node_by_id[cid]["degree"] + node_by_id[other]["degree"]
                                f = (k_repel / d2) * min(1.85, 1.0 + node_by_id[other]["degree"] * 0.024)
                                req_sep = min_sep + min(18.0, deg_sum * 0.16)
                                if d < req_sep:
                                    f += (req_sep - d) * 1.35
                                dx_acc += (dx / d) * f
                                dy_acc += (dy / d) * f
                disp[cid][0] += dx_acc
                disp[cid][1] += dy_acc

            # 3) Strong intra-cluster springs + cohesive cross-cluster bridge springs (keeps connected partners nearby!)
            for e in comp_edges:
                s, t = e["source"], e["target"]
                sx, sy = pos[s]
                tx, ty = pos[t]
                dx = tx - sx
                dy = ty - sy
                d = math.hypot(dx, dy) or 0.1
                cat = e.get("category", "other")
                same_comm = node_comm.get(s, -1) == node_comm.get(t, -2)

                if same_comm:
                    ideal = max(46.0, edge_ideal_len.get(cat, 65.0) * 0.72)
                    k_s = 0.30 if e.get("sourceType") != "infobox_team_cohort" else 0.24
                else:
                    ideal = 175.0
                    k_s = 0.042

                d_min = max(1, min(len(adj_list[s]), len(adj_list[t])))
                pull = ((d - ideal) * k_s) / math.sqrt(d_min)
                fx = (dx / d) * pull
                fy = (dy / d) * pull
                disp[s][0] += fx
                disp[s][1] += fy
                disp[t][0] -= fx
                disp[t][1] -= fy

            # 3b) Co-related & 2-hop Friends-of-Friends attraction springs (pull shared-bridge pairs closer)
            for s, t, fw in comp_fof:
                sx, sy = pos[s]
                tx, ty = pos[t]
                dx = tx - sx
                dy = ty - sy
                d = math.hypot(dx, dy) or 0.1
                same_comm = node_comm.get(s, -1) == node_comm.get(t, -2)
                ideal_fof = 86.0 if same_comm else 142.0
                if d <= ideal_fof:
                    continue
                pull = (d - ideal_fof) * (0.085 if same_comm else 0.05) * min(1.8, fw)
                fx = (dx / d) * pull
                fy = (dy / d) * pull
                disp[s][0] += fx
                disp[s][1] += fy
                disp[t][0] -= fx
                disp[t][1] -= fy

            grav_x = 0.0028 if is_giant else 0.015
            grav_y = 0.0034 if is_giant else 0.015
            max_step = (42.0 if is_giant else 20.0) * alpha + 2.5

            for cid in comp_ids:
                px, py = pos[cid]
                disp[cid][0] -= px * grav_x
                disp[cid][1] -= py * grav_y
                vx = (vel[cid][0] + disp[cid][0] * 0.40) * 0.58
                vy = (vel[cid][1] + disp[cid][1] * 0.40) * 0.58
                spd = math.hypot(vx, vy)
                if spd > max_step:
                    vx = (vx / spd) * max_step
                    vy = (vy / spd) * max_step
                vel[cid][0] = vx
                vel[cid][1] = vy
                pos[cid][0] += vx
                pos[cid][1] += vy

        mean_x = sum(p[0] for p in pos.values()) / max(1, m)
        mean_y = sum(p[1] for p in pos.values()) / max(1, m)
        for cid in comp_ids:
            pos[cid][0] -= mean_x
            pos[cid][1] -= mean_y

        sub_discs: list[tuple[float, float, float]] = []
        if is_giant and num_comms > 1:
            macro_pts: dict[int, list[str]] = defaultdict(list)
            for c_idx, c_list in enumerate(communities):
                if not c_list:
                    continue
                mi = comm_macro[c_idx]
                macro_pts[mi].extend(c_list)
                gx = sum(pos[cid][0] for cid in c_list) / len(c_list)
                gy = sum(pos[cid][1] for cid in c_list) / len(c_list)
                gr = max((math.hypot(pos[cid][0] - gx, pos[cid][1] - gy) for cid in c_list), default=18.0)
                sub_discs.append((gx, gy, gr + 20.0))

            for mi, ids in sorted(macro_pts.items(), key=lambda kv: -len(kv[1])):
                top_id = max(ids, key=lambda cid: node_by_id[cid]["degree"])
                mx = sum(pos[cid][0] for cid in ids) / len(ids)
                my = sum(pos[cid][1] for cid in ids) / len(ids)
                mr = max((math.hypot(pos[cid][0] - mx, pos[cid][1] - my) for cid in ids), default=60.0)
                macro_label = make_unique_cluster_label(ids, top_id)
                for cid in ids:
                    # Keep sub-cluster specificity when meaningful, prefixed by distinct macro galaxy name
                    sub_nm = node_by_id[cid].get("clusterName", "")
                    if not sub_nm or sub_nm == node_by_id[top_id]["name"]:
                        node_by_id[cid]["clusterName"] = macro_label
                    else:
                        node_by_id[cid]["clusterName"] = f"{macro_label} · {sub_nm.split('·')[-1].strip()}"
                clusters_meta.append({
                    "id": f"c{comp_idx}-g{mi}",
                    "name": macro_label,
                    "x": round(mx, 1),
                    "y": round(my, 1),
                    "r": round(mr, 1),
                    "count": len(ids),
                    "color": node_by_id[top_id].get("clusterColor", group_hue_color(hue_offset + mi)),
                })
        else:
            cr = max((math.hypot(pos[cid][0], pos[cid][1]) for cid in comp_ids), default=24.0)
            sub_discs.append((0.0, 0.0, cr + 34.0))
        return pos, sub_discs, used_macros

    DISC_CELL = 240.0
    disc_grid: dict[tuple[int, int], list[tuple[float, float, float]]] = defaultdict(list)

    def add_placed_disc(px: float, py: float, pr: float) -> None:
        d = (px, py, pr)
        r_cells = int(math.ceil((pr + 60.0) / DISC_CELL))
        gx, gy = int(px // DISC_CELL), int(py // DISC_CELL)
        for ox in range(-r_cells, r_cells + 1):
            for oy in range(-r_cells, r_cells + 1):
                disc_grid[(gx + ox, gy + oy)].append(d)

    def disc_fits(cx: float, cy: float, cr: float, gap: float) -> bool:
        span = int(math.ceil((cr + gap + 60.0) / DISC_CELL))
        gx, gy = int(cx // DISC_CELL), int(cy // DISC_CELL)
        checked = set()
        for ox in range(-span, span + 1):
            for oy in range(-span, span + 1):
                for item in disc_grid.get((gx + ox, gy + oy), ()):
                    iid = id(item)
                    if iid in checked:
                        continue
                    checked.add(iid)
                    px, py, pr = item
                    if math.hypot(cx - px, cy - py) < (cr + pr + gap):
                        return False
        return True

    def find_open_spot_near(
        ax: float,
        ay: float,
        cr: float,
        gap: float,
        base_ang: float,
        start_r: float = 42.0,
        step_inc: float = 34.0,
        max_rings: int = 800,
    ) -> tuple[float, float, float]:
        sr = start_r
        for _ in range(max_rings):
            for sub_a in range(14):
                ang = base_ang + sub_a * (2.0 * math.pi / 14.0)
                cand_x = ax + sr * 1.18 * math.cos(ang)
                cand_y = ay + sr * 0.92 * math.sin(ang)
                if disc_fits(cand_x, cand_y, cr, gap):
                    return cand_x, cand_y, sr
            sr += step_inc
        return ax + sr * math.cos(base_ang), ay + sr * math.sin(base_ang), sr

    next_outer_hue_idx = 28
    hue_cursor = 0
    aff_anchor_coords: dict[str, tuple[float, float, str]] = {}

    for c_idx, comp in enumerate(components):
        is_giant = len(comp) >= 220
        c_pos, c_discs, used_macros = simulate_component(comp, is_giant, c_idx, hue_cursor)
        hue_cursor += used_macros
        if c_idx == 0:
            ox, oy = 0.0, 0.0
            for dx, dy, dr in c_discs:
                add_placed_disc(dx, dy, dr)
            # Register well-connected hubs & affiliation anchors so smaller groups sit beside their 2-hop families
            for cid in comp[: min(420, len(comp))]:
                if node_by_id[cid].get("degree", 0) >= 4:
                    lx, ly = c_pos[cid]
                    c_col = node_by_id[cid].get("clusterColor", "#38bdf8")
                    placed_hub_vecs.append(svd_emb[idx_of[cid]])
                    placed_hub_coords.append((lx, ly, c_col))
                    for aff in node_by_id[cid].get("affiliations", []):
                        aff_anchor_coords.setdefault(aff["name"], (lx, ly, c_col))
            placed_hub_mat = None
        else:
            cr = max((math.hypot(dx, dy) + dr for dx, dy, dr in c_discs), default=28.0)
            base_ang = (c_idx * golden) % (2.0 * math.pi)
            sem = find_semantic_anchor(comp[0], min_sim=0.28)
            if sem is None:
                for cid in comp[:3]:
                    for aff in node_by_id[cid].get("affiliations", []):
                        if aff["name"] in aff_anchor_coords:
                            sem = aff_anchor_coords[aff["name"]]
                            break
                    if sem is not None:
                        break
            if sem is not None:
                ax, ay, sem_color = sem
                ox, oy, _ = find_open_spot_near(ax, ay, cr, 28.0, base_ang, start_r=45.0, step_inc=max(32.0, cr * 0.25))
            else:
                sem_color = None
                ox, oy, _ = find_open_spot_near(0.0, 0.0, cr, 32.0, base_ang, start_r=170.0, step_inc=max(44.0, cr * 0.22))
            for dx, dy, dr in c_discs:
                add_placed_disc(ox + dx, oy + dy, dr)

            if not is_giant:
                # Color non-giant component by matched affiliation, 2-hop semantic neighbor hue, or coherent outer hue
                comp_affs = [aff["name"] for cid in comp for aff in node_by_id[cid].get("affiliations", [])]
                matched_hex = next((aff_color_map[a] for a in comp_affs if a in aff_color_map), None) or sem_color
                if not matched_hex:
                    matched_hex = group_hue_color(next_outer_hue_idx)
                    next_outer_hue_idx += 1
                    if comp_affs:
                        aff_color_map.setdefault(comp_affs[0], matched_hex)
                comp_label = node_by_id[comp[0]]["name"]
                for cid in comp:
                    node_by_id[cid]["clusterId"] = f"comp-{c_idx}"
                    node_by_id[cid]["clusterName"] = comp_label
                    node_by_id[cid]["clusterColor"] = matched_hex

        for cid, (lx, ly) in c_pos.items():
            node_by_id[cid]["x"] = round(ox + lx, 1)
            node_by_id[cid]["y"] = round(oy + ly, 1)

    if isolated:
        skip_bases = {"earth", "prime earth", "new earth", "united states", "united states of america", "unknown", "mobile"}
        iso_buckets: dict[str, list[str]] = defaultdict(list)
        for cid in isolated:
            n = node_by_id[cid]
            bases = [b for b in n.get("baseOfOperations", []) if b.lower().strip() not in skip_bases]
            affs = [a["name"] for a in n.get("affiliations", [])]
            key = affs[0] if affs else (bases[0] if bases else f"{n.get('universe', 'DC')}_{n['alignment']}")
            iso_buckets[key].append(cid)

        bucket_colors: dict[str, str] = {}
        fine_iso_groups: list[tuple[str, list[str]]] = []
        for k, ids in sorted(iso_buckets.items(), key=lambda kv: (-len(kv[1]), kv[0])):
            if k in aff_color_map:
                bucket_colors[k] = aff_color_map[k]
            else:
                bucket_colors[k] = group_hue_color(next_outer_hue_idx)
                next_outer_hue_idx += 1
            ids.sort(key=lambda cid: (node_by_id[cid]["alignment"], node_by_id[cid]["name"]))
            for start in range(0, len(ids), 10):
                fine_iso_groups.append((k, ids[start : start + 10]))

        for g_idx, (bucket_key, g_ids) in enumerate(fine_iso_groups):
            gr = max(16.0, math.sqrt(len(g_ids)) * 11.0)
            base_ang = ((len(components) + g_idx) * golden) % (2.0 * math.pi)
            sem = find_semantic_anchor(g_ids[0], min_sim=0.28) or aff_anchor_coords.get(bucket_key)
            if sem is None and clusters_meta:
                # Place orphan continuity groups cleanly around a matching macro sector instead of an outer moat ring
                cm = clusters_meta[g_idx % len(clusters_meta)]
                sem = (cm["x"], cm["y"], cm["color"])
            if sem is not None:
                ax, ay, sem_color = sem
                ox, oy, _ = find_open_spot_near(ax, ay, gr, 20.0, base_ang, start_r=42.0, step_inc=30.0)
                b_color = aff_color_map.get(bucket_key) or bucket_colors.get(bucket_key) or sem_color
            else:
                ox, oy, _ = find_open_spot_near(0.0, 0.0, gr, 22.0, base_ang, start_r=140.0, step_inc=36.0)
                b_color = bucket_colors[bucket_key]
            add_placed_disc(ox, oy, gr)

            for local_i, cid in enumerate(g_ids):
                node_by_id[cid]["clusterId"] = f"iso-{g_idx}"
                node_by_id[cid]["clusterName"] = bucket_key
                node_by_id[cid]["clusterColor"] = b_color
                lang = local_i * golden
                lr = (11.0 if len(g_ids) > 1 else 0.0) * math.sqrt((local_i + 0.5) / max(1, len(g_ids))) + 9.0 * math.sqrt(local_i)
                node_by_id[cid]["x"] = round(ox + lr * math.cos(lang) + det_jitter(cid, "ix") * 5.0, 1)
                node_by_id[cid]["y"] = round(oy + lr * math.sin(lang) + det_jitter(cid, "iy") * 5.0, 1)

    # 3. Position organization hubs near 3D centroid of their members
    org_coords: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    org_by_id = {o["id"]: o for o in orgs}
    for o in orgs:
        o["x"] = 0.0
        o["y"] = 0.0
        o["z"] = 0.0
        o["clusterColor"] = aff_color_map.get(o["name"], "#a855f7")
    for n in nodes:
        nx, ny, nz = n.get("x", 0.0), n.get("y", 0.0), n.get("z", 0.0)
        for aff in n.get("affiliations", []):
            oid = f"org-{slugify(aff['name'])}"
            if oid in org_by_id:
                org_coords[oid][0] += nx
                org_coords[oid][1] += ny
                org_coords[oid][2] += nz
                org_coords[oid][3] += 1.0
    for oid, (sx, sy, sz, cnt) in org_coords.items():
        if cnt > 0:
            org_by_id[oid]["x"] = round(sx / cnt, 1)
            org_by_id[oid]["y"] = round(sy / cnt, 1)
            org_by_id[oid]["z"] = round(sz / cnt, 1)

    clusters_meta.sort(key=lambda c: -c["count"])
    return clusters_meta


def main():
    conn = sqlite3.connect(DB_PATH)
    pages = conn.execute(
        "SELECT title, pageid, fullurl, thumbnail, categories_json, wikitext FROM pages WHERE pageid > 0"
    ).fetchall()
    redir_rows = conn.execute("SELECT source_title, target_title FROM redirects").fetchall()

    print(f"Loaded {len(pages)} valid pages and {len(redir_rows)} redirects from SQLite.")

    # Build lookup maps
    canonical_pages: dict[str, dict] = {}
    alias_to_canonical: dict[str, str] = {}
    used_ids: set[str] = set()

    for src, dst in redir_rows:
        alias_to_canonical[src.lower()] = dst
        alias_to_canonical[src.replace("_", " ").lower()] = dst

    for title, pid, fullurl, thumb, cats_json, wikitext in pages:
        if any(title.startswith(prefix) for prefix in ("User:", "User blog:", "Template:", "Draft:", "Sandbox:", "Category:")):
            continue
        if not wikitext or wikitext.lstrip().upper().startswith("#REDIRECT"):
            continue
        fields = extract_character_template(wikitext)
        if not fields:
            continue

        def single_line(val: str) -> str:
            return re.sub(r"\s*\n+\s*", "; ", val).strip(" ;")

        cats = json.loads(cats_json or "[]")
        page_title_field = single_line(clean_wikitext(fields.get("PageTitle", "")))
        real_name = single_line(clean_wikitext(fields.get("RealName", "")))
        main_alias = single_line(clean_wikitext(fields.get("MainAlias", "")))
        aliases = parse_list_field(fields.get("Aliases", ""))
        alignment = single_line(clean_wikitext(fields.get("Alignment", ""))) or "Neutral"
        if alignment not in {"Good", "Bad", "Neutral"}:
            if "good" in alignment.lower() or "hero" in alignment.lower():
                alignment = "Good"
            elif "bad" in alignment.lower() or "evil" in alignment.lower() or "villain" in alignment.lower():
                alignment = "Bad"
            else:
                alignment = "Neutral"

        raw_overview = clean_wikitext(fields.get("Overview", ""))
        history_clean = clean_prose_block(fields.get("HistoryText", ""), 900)
        overview = raw_overview or history_clean[:600]
        # Avoid repeating identical overview text inside History Summary
        history_summary = history_clean if raw_overview and history_clean and history_clean[:120] != overview[:120] else ""

        personality = clean_prose_block(fields.get("Personality", ""), 500)
        powers = clean_prose_block(fields.get("Powers", ""), 550)
        abilities = clean_prose_block(fields.get("Abilities", ""), 550)
        weaknesses = clean_prose_block(fields.get("Weaknesses", ""), 520)
        weapons = parse_list_field(fields.get("Weapons", ""), 6)
        equipment = parse_list_field(fields.get("Equipment", ""), 6)
        transportation = parse_list_field(fields.get("Transportation", ""), 5)
        trivia = parse_list_field(fields.get("Trivia", ""), 4)
        notes = clean_prose_block(fields.get("Notes", ""), 420)
        recommended = parse_list_field(fields.get("Recommended", ""), 6)

        eyes = clean_vital_value(fields.get("Eyes", ""))
        hair = clean_vital_value(fields.get("Hair", ""))
        height = clean_vital_value(fields.get("Height", ""))
        weight = clean_vital_value(fields.get("Weight", ""))
        education = clean_vital_value(fields.get("Education", ""))
        quote_source = clean_wikitext(fields.get("QuoteSource", ""))[:160]

        affiliations = parse_affiliations(fields.get("Affiliation", ""))
        creators = parse_list_field(fields.get("Creators", ""))
        first_app = clean_wikitext(fields.get("First", ""))
        quotation = clean_wikitext(fields.get("Quotation", ""))
        speaker = clean_wikitext(fields.get("Speaker", ""))

        # Infer debut year from categories like "Category:2011 Character Debuts"
        debut_year = extract_first_year(first_app)
        if not debut_year:
            for c in cats:
                m = re.search(r"(\d{4})\s+Character Debuts", c)
                if m:
                    debut_year = int(m.group(1))
                    break

        paren_match = re.search(r"\(([^()]+)\)$", title)
        paren_universe = paren_match.group(1).strip() if paren_match else ""
        base_title_name = re.sub(r"\s*\([^()]+\)$", "", title).strip() or title
        universe_field = single_line(clean_wikitext(fields.get("Universe", "")))
        universe = universe_field or paren_universe or "DC Multiverse"

        display_name = main_alias or base_title_name
        if real_name and main_alias and real_name.lower() != main_alias.lower():
            short_label = f"{main_alias}"
        else:
            short_label = display_name

        base_char_id = slugify(title)
        char_id = base_char_id
        suffix_n = 2
        while char_id in used_ids:
            char_id = f"{base_char_id}-{suffix_n}"
            suffix_n += 1
        used_ids.add(char_id)

        id_raw = single_line(clean_wikitext(fields.get("Identity", ""))).strip()
        id_low = id_raw.lower()
        identity_val = "Secret" if "secret" in id_low else ("Public" if "public" in id_low else ("No Dual" if "no dual" in id_low else ("Known" if id_low and id_low not in {"|", "-", "n/a", "none", "unknown"} else "")))
        gen_raw = single_line(clean_wikitext(fields.get("Gender", ""))).strip()
        gen_low = gen_raw.lower()
        gender_val = (
            "Female" if gen_low == "female"
            else "Male" if gen_low == "male"
            else "Non-binary" if "non-binary" in gen_low or "nonbinary" in gen_low
            else "Genderless" if "genderless" in gen_low
            else "Intersex" if "intersex" in gen_low
            else ""
        )
        mar_raw = single_line(clean_wikitext(fields.get("MaritalStatus", ""))).strip()
        mar_val = mar_raw.title() if mar_raw.lower() in {"single", "married", "widowed", "divorced", "engaged", "separated", "remarried"} else mar_raw

        canonical_pages[title] = {
            "id": char_id,
            "wikiTitle": title,
            "name": short_label,
            "fullTitle": title,
            "realName": real_name or base_title_name,
            "mainAlias": main_alias,
            "aliases": aliases,
            "alignment": alignment,
            "identity": identity_val,
            "universe": universe,
            "_paren_universe": paren_universe or universe,
            "status": "Deceased" if "deceased" in fields.get("Status", "").lower() or "Category:Deceased Characters" in cats else "Alive",
            "gender": gender_val,
            "race": single_line(clean_wikitext(fields.get("Race", ""))),
            "citizenship": single_line(clean_wikitext(fields.get("Citizenship", ""))),
            "maritalStatus": mar_val,
            "occupation": single_line(clean_wikitext(fields.get("Occupation", ""))),
            "eyes": eyes,
            "hair": hair,
            "height": height,
            "weight": weight,
            "education": education,
            "baseOfOperations": parse_list_field(fields.get("BaseOfOperations", "")),
            "creators": creators,
            "firstAppearance": single_line(first_app),
            "debutYear": debut_year,
            "quotation": quotation[:360] if quotation else "",
            "speaker": speaker,
            "quoteSource": quote_source,
            "overview": overview[:1200] if overview else "",
            "historySummary": history_summary,
            "personality": personality,
            "powers": powers,
            "abilities": abilities,
            "weaknesses": weaknesses,
            "weapons": weapons,
            "equipment": equipment,
            "transportation": transportation,
            "trivia": trivia,
            "notes": notes,
            "recommended": recommended,
            "thumbnail": thumb or "",
            "wikiUrl": fullurl or f"https://dc.fandom.com/wiki/{title.replace(' ', '_')}",
            "affiliations": affiliations,
            "_raw_relatives": fields.get("Relatives", ""),
            "_raw_prose": "\n".join([
                fields.get("Overview", ""),
                fields.get("Personality", ""),
                fields.get("Notes", ""),
                fields.get("Trivia", ""),
                fields.get("Powers", ""),
                fields.get("HistoryText", "")[:18000],
            ]),
            "_raw_wikitext": wikitext,
        }

        alias_to_canonical[title.lower()] = title
        if page_title_field:
            alias_to_canonical[page_title_field.lower()] = title

    # Follow multi-hop redirects into canonical_pages, preferring matching continuity
    def resolve_title(raw_t: str, src_universe: str | None = None) -> str | None:
        t = raw_t.replace("_", " ").strip()
        if t in canonical_pages:
            return t
        low = t.lower()
        for _ in range(3):
            if low in alias_to_canonical:
                nxt = alias_to_canonical[low]
                if nxt in canonical_pages:
                    return nxt
                low = nxt.lower()
            else:
                break
        if src_universe:
            cand_key = f"{t} ({src_universe})".lower()
            if cand_key in alias_to_canonical:
                cand = alias_to_canonical[cand_key]
                if cand in canonical_pages:
                    return cand
        for fallback_u in ("New Earth", "Prime Earth", "Earth-One"):
            cand_key = f"{t} ({fallback_u})".lower()
            if cand_key in alias_to_canonical:
                cand = alias_to_canonical[cand_key]
                if cand in canonical_pages:
                    return cand
        return None

    # Build Edges
    edges: list[dict] = []
    seen_edges: set[tuple[str, str, str, str]] = set()

    def add_edge(src_title: str, dst_title: str, category: str, label: str, source_type: str, evidence: str = ""):
        if src_title == dst_title:
            return
        src_id = canonical_pages[src_title]["id"]
        dst_id = canonical_pages[dst_title]["id"]
        norm_lbl = label.lower().strip()
        key = (src_id, dst_id, category, norm_lbl)
        if key in seen_edges:
            return
        seen_edges.add(key)
        edges.append({
            "id": f"e-{len(edges)+1}",
            "source": src_id,
            "target": dst_id,
            "category": category,
            "label": label,
            "sourceType": source_type,
            "evidence": evidence[:140] if evidence else "",
        })

    # 1. Explicit Relatives (highest fidelity)
    for title, node in canonical_pages.items():
        su = node.get("_paren_universe")
        for raw_target, cat, lbl in parse_relatives(node["_raw_relatives"]):
            canon_target = resolve_title(raw_target, su)
            if not canon_target:
                continue
            add_edge(
                canon_target,
                title,
                cat,
                lbl,
                "infobox_relatives",
                f"Listed in {node['name']}'s Relatives infobox as: {lbl}.",
            )

    # 2. Contextual prose relationships (Friendship, Mentorship, Rivalry, Romantic, Familial)
    for title, node in canonical_pages.items():
        su = node.get("_paren_universe")
        local_resolver = (lambda rt, u=su: resolve_title(rt, u))
        for target_title, cat, lbl, evidence in extract_prose_relations(title, node["_raw_prose"], local_resolver):
            add_edge(title, target_title, cat, lbl, "wiki_prose", evidence)

    # 2b. Reduce two-way implied redundancies cleanly (e.g., father+daughter -> father, sister+brother -> sibling, husband+wife -> spouse)
    RE_SENIOR_REL = re.compile(
        r"\b(father|mother|adoptive father|adoptive mother|stepfather|stepmother|foster father|foster mother|grandfather|grandmother|ancestor|progenitor|uncle|aunt|father-in-law|mother-in-law|mentor|creator|genetic template|template|host|recruiter|leader|caretaker|slayer)\b",
        re.I,
    )
    RE_JUNIOR_REL = re.compile(
        r"\b(son|daughter|child|grandson|granddaughter|grandchild|nephew|niece|descendant|creation|prot[eé]g[eé]|apprentice|student|sidekick|son-in-law|daughter-in-law)\b",
        re.I,
    )
    RE_SIBLING_REL = re.compile(
        r"\b(brother|sister|sibling|twin|half-brother|half-sister|half-sibling|stepbrother|stepsister|step-sibling)\b",
        re.I,
    )

    infobox_kin_pairs: set[tuple[str, str]] = set()
    for e in edges:
        if e.get("sourceType") == "infobox_relatives" and e["category"] in ("familial", "romantic"):
            a, b = e["source"], e["target"]
            infobox_kin_pairs.add((min(a, b), max(a, b)))

    def _score_canonical_edge(e: dict) -> float:
        lbl = (e.get("label") or "").lower()
        st = e.get("sourceType") or ""
        s = 1000.0 if st == "infobox_relatives" else (300.0 if st == "wiki_prose" else 100.0)
        if RE_SENIOR_REL.search(lbl):
            s += 220.0
        if RE_JUNIOR_REL.search(lbl) and not RE_SENIOR_REL.search(lbl):
            s -= 140.0
        if lbl in {"parent / child", "relative", "spouse"}:
            s -= 60.0
        for kw, bonus in (
            ("arch-nemesis", 65.0),
            ("slayer", 55.0),
            ("sworn enemy", 50.0),
            ("enemy", 40.0),
            ("rival", 35.0),
            ("clashed with", 15.0),
            ("best friend", 50.0),
            ("close friend", 45.0),
            ("trusted ally", 40.0),
            ("childhood friend", 38.0),
            ("friend", 30.0),
            ("ally", 25.0),
        ):
            if kw in lbl:
                s += bonus
                break
        return s + min(len(lbl), 25) * 0.1

    def _unify_group_label(grp: list[dict], best: dict) -> str:
        if len(grp) <= 1:
            return best["label"]
        lbls = [(e.get("label") or "").lower() for e in grp]
        cat = best["category"]
        if cat == "familial" and all(RE_SIBLING_REL.search(l) for l in lbls):
            joined = " ".join(lbls)
            if "twin" in joined:
                return "twin"
            if "half-" in joined or "half " in joined:
                return "half-sibling"
            if "step" in joined:
                return "step-sibling"
            if "in-law" in joined:
                return "sibling-in-law"
            if "adopt" in joined:
                return "adoptive sibling"
            return "sibling"
        if cat == "romantic":
            joined = " ".join(lbls)
            if "ex-husband" in joined or "ex-wife" in joined or "ex-spouse" in joined:
                return "ex-spouse"
            if ("husband" in joined and "wife" in joined) or (
                "spouse" in joined and ("husband" in joined or "wife" in joined)
            ):
                return "spouse"
            if "fianc" in joined:
                return "engaged"
            if "boyfriend" in joined and "girlfriend" in joined:
                return "romantic partner"
        return best["label"]

    grouped_edges: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    for e in edges:
        a, b = e["source"], e["target"]
        pair = (min(a, b), max(a, b))
        if e.get("sourceType") == "wiki_prose" and e["category"] == "familial" and pair in infobox_kin_pairs:
            continue
        grouped_edges[(pair[0], pair[1], e["category"])].append(e)

    pair_buckets: dict[tuple[str, str], list[tuple[float, dict]]] = defaultdict(list)
    for (p0, p1, _cat), grp in grouped_edges.items():
        best = max(grp, key=_score_canonical_edge)
        e_copy = dict(best)
        e_copy["label"] = _unify_group_label(grp, best)
        pair_buckets[(p0, p1)].append((_score_canonical_edge(e_copy), e_copy))

    deduped_edges: list[dict] = []
    for _pair, scored_list in pair_buckets.items():
        # Keep at most the 2 highest-signal distinct relationship categories per character pair
        scored_list.sort(key=lambda item: item[0], reverse=True)
        for idx_k, (_sc, e_copy) in enumerate(scored_list):
            if idx_k >= 2 and e_copy.get("sourceType") != "infobox_relatives":
                continue
            if idx_k >= 1 and e_copy.get("label") in {"clashed with", "saved / assisted"} and scored_list[0][0] >= 300.0:
                continue
            e_copy["id"] = f"e-{len(deduped_edges) + 1}"
            deduped_edges.append(e_copy)
    edges = deduped_edges

    # 2c. Sparse Team Cohort Bridges (connect isolated / low-degree characters within same continuity/squad)
    base_degree = Counter()
    for e in edges:
        base_degree[e["source"]] += 1
        base_degree[e["target"]] += 1

    team_roster: dict[str, list[tuple[str, bool]]] = defaultdict(list)
    for title, node in canonical_pages.items():
        u_tag = node.get("_paren_universe") or node["universe"]
        for aff in node["affiliations"]:
            team_roster[f"{aff['name']}||{u_tag}"].append((title, aff["former"]))

    skip_cohort_teams = {"Earth", "United States of America", "United States Government", "United Nations", "Prime Earth", "New Earth"}
    added_cohort_count = Counter()
    for team_key, roster in sorted(team_roster.items(), key=lambda kv: (len(kv[1]), kv[0])):
        team_name = team_key.split("||", 1)[0]
        if len(roster) < 2 or team_name in skip_cohort_teams:
            continue
        ranked = sorted(
            roster,
            key=lambda item: (
                item[1],
                -base_degree[canonical_pages[item[0]]["id"]],
                item[0],
            ),
        )
        anchors = [t for t, _ in ranked[: min(2, len(ranked))]]
        for idx_m, (member_title, is_former) in enumerate(ranked):
            mid = canonical_pages[member_title]["id"]
            if member_title in anchors:
                if len(anchors) == 2 and member_title == anchors[1] and base_degree[mid] < 4:
                    add_edge(
                        anchors[1],
                        anchors[0],
                        "friendship",
                        f"teammate ({team_name})",
                        "infobox_team_cohort",
                        f"Both listed under {team_name}.",
                    )
                continue
            if base_degree[mid] >= 4 or added_cohort_count[mid] >= 2:
                continue
            anchor = anchors[idx_m % len(anchors)]
            lbl = f"former teammate ({team_name})" if is_former else f"teammate ({team_name})"
            add_edge(
                member_title,
                anchor,
                "friendship",
                lbl,
                "infobox_team_cohort",
                f"Both listed under Affiliation: {team_name}.",
            )
            added_cohort_count[mid] += 1

    # 2d. Article Co-Mention Extraction & Bridges (links isolated/low-degree characters via wiki article citations)
    directed_mentions: dict[str, Counter[str]] = defaultdict(Counter)
    reverse_mentions: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for title, node in canonical_pages.items():
        wt = node.get("_raw_wikitext") or ""
        if not wt:
            continue
        su = node.get("_paren_universe")
        counts: Counter[str] = Counter()
        for m in RE_LINK.finditer(wt):
            raw_t = m.group(1)
            canon_t = resolve_title(raw_t, su)
            if canon_t and canon_t != title:
                counts[canon_t] += 1
        if counts:
            directed_mentions[title] = counts
            for tgt_t, cnt in counts.items():
                reverse_mentions[tgt_t].append((title, cnt))

    mention_pairs: dict[tuple[str, str], float] = {}
    for src_t, counts in directed_mentions.items():
        sid = canonical_pages[src_t]["id"]
        for tgt_t, cnt in counts.items():
            tid = canonical_pages[tgt_t]["id"]
            if sid == tid:
                continue
            pair = (min(sid, tid), max(sid, tid))
            rev_cnt = directed_mentions.get(tgt_t, {}).get(src_t, 0)
            w = min(4.2, 1.0 + math.log1p(cnt) * (1.45 if rev_cnt > 0 else 1.0))
            if w > mention_pairs.get(pair, 0.0):
                mention_pairs[pair] = w

    cur_deg_post_cohort: Counter[str] = Counter()
    existing_undirected: set[tuple[str, str]] = set()
    for e in edges:
        a, b = e["source"], e["target"]
        cur_deg_post_cohort[a] += 1
        cur_deg_post_cohort[b] += 1
        existing_undirected.add((min(a, b), max(a, b)))

    mention_bridges_added = 0
    for title in sorted(canonical_pages.keys()):
        node = canonical_pages[title]
        nid = node["id"]
        if cur_deg_post_cohort[nid] >= 2:
            continue
        # Rank candidates: prefer mutual mentions and moderate-degree peers so mega-hubs aren't buried in 1-way links
        cands: dict[str, float] = {}
        for tgt_t, cnt in directed_mentions.get(title, {}).items():
            rev_cnt = directed_mentions.get(tgt_t, {}).get(title, 0)
            p_deg = cur_deg_post_cohort[canonical_pages[tgt_t]["id"]]
            hub_penalty = 1.0 + max(0, p_deg - 10) * 0.22
            cands[tgt_t] = ((cnt * 1.5) + (rev_cnt * 3.5)) / hub_penalty
        for src_t, cnt in reverse_mentions.get(title, []):
            p_deg = cur_deg_post_cohort[canonical_pages[src_t]["id"]]
            hub_penalty = 1.0 + max(0, p_deg - 10) * 0.22
            cands[src_t] = max(cands.get(src_t, 0.0), (cnt * 1.35) / hub_penalty)
        if not cands:
            continue
        needed = 1 if cur_deg_post_cohort[nid] == 1 else 2
        added_here = 0
        for peer_t, score in sorted(cands.items(), key=lambda kv: (-kv[1], kv[0])):
            pid = canonical_pages[peer_t]["id"]
            pair = (min(nid, pid), max(nid, pid))
            if pair in existing_undirected:
                continue
            is_mutual = peer_t in directed_mentions.get(title, {}) and title in directed_mentions.get(peer_t, {})
            if cur_deg_post_cohort[nid] > 0 and not is_mutual:
                continue
            existing_undirected.add(pair)
            cur_deg_post_cohort[nid] += 1
            cur_deg_post_cohort[pid] += 1
            lbl = "co-mentioned in articles" if is_mutual else "mentioned in article"
            add_edge(
                title,
                peer_t,
                "other",
                lbl,
                "wiki_mention",
                f"Mutual wiki article citations between {node['name']} and {canonical_pages[peer_t]['name']}."
                if is_mutual
                else f"Linked in wiki article text ({canonical_pages[peer_t]['name']}).",
            )
            mention_bridges_added += 1
            added_here += 1
            if added_here >= needed:
                break

    print(f"Extracted {len(mention_pairs)} character co-mention pairs; added {mention_bridges_added} article-mention bridges.")

    # 3. Affiliation Hierarchy Nodes (teams/orgs with >= 4 indexed members)
    aff_members: dict[str, list[tuple[str, bool, str]]] = defaultdict(list)
    for title, node in canonical_pages.items():
        for aff in node["affiliations"]:
            aff_members[aff["name"]].append((node["id"], aff["former"], aff["wikiTitle"]))

    existing_char_ids = {n["id"] for n in canonical_pages.values()}
    team_nodes: list[dict] = []
    team_edges: list[dict] = []
    for team_name, members in sorted(aff_members.items(), key=lambda kv: -len(kv[1])):
        if len(members) < 4:
            continue
        team_id = f"org-{slugify(team_name)}"
        if team_id in existing_char_ids:
            continue
        team_nodes.append({
            "id": team_id,
            "wikiTitle": members[0][2],
            "name": team_name,
            "fullTitle": team_name,
            "realName": team_name,
            "mainAlias": team_name,
            "aliases": [],
            "alignment": "Organization",
            "nodeType": "organization",
            "identity": "Organization",
            "universe": "DC Multiverse",
            "status": "Active",
            "gender": "",
            "race": "",
            "citizenship": "",
            "maritalStatus": "",
            "occupation": "Team / Organization",
            "baseOfOperations": [],
            "creators": [],
            "firstAppearance": "",
            "debutYear": None,
            "quotation": "",
            "speaker": "",
            "overview": f"DC organization/faction with {len(members)} indexed members in this graph.",
            "personality": "",
            "powers": "",
            "abilities": "",
            "thumbnail": "",
            "wikiUrl": f"https://dc.fandom.com/wiki/{members[0][2].replace(' ', '_')}",
            "affiliations": [],
            "memberCount": len(members),
        })
        for char_id, is_former, _ in members:
            team_edges.append({
                "id": f"e-org-{len(team_edges)+1}",
                "source": char_id,
                "target": team_id,
                "category": "affiliation",
                "label": "former member" if is_former else "member",
                "sourceType": "infobox_affiliation",
            })

    # Compute degrees on character-only graph
    char_degree = Counter()
    cat_counts = Counter()
    for e in edges:
        char_degree[e["source"]] += 1
        char_degree[e["target"]] += 1
        cat_counts[e["category"]] += 1

    final_char_nodes = []
    for node in canonical_pages.values():
        node.pop("_raw_relatives", None)
        node.pop("_raw_prose", None)
        node.pop("_raw_wikitext", None)
        node.pop("_paren_universe", None)
        node["nodeType"] = "character"
        node["degree"] = char_degree[node["id"]]
        final_char_nodes.append(node)

    # Sort nodes by degree desc so top hubs come first
    final_char_nodes.sort(key=lambda n: (-n["degree"], n["name"]))

    print("Computing high-dimensional SVD + article-mention 3D constellation layout...")
    clusters_meta = compute_precomputed_layout(final_char_nodes, edges, team_nodes, mention_pairs)

    # Split heavy prose, extra vitals, arsenal & trivia into dc_profiles.json, while slimming dc_graph.json
    profile_keys = [
        "occupation",
        "firstAppearance",
        "quotation",
        "speaker",
        "quoteSource",
        "overview",
        "historySummary",
        "personality",
        "powers",
        "abilities",
        "weaknesses",
        "weapons",
        "equipment",
        "transportation",
        "trivia",
        "notes",
        "recommended",
        "eyes",
        "hair",
        "height",
        "weight",
        "education",
        "affiliations",
    ]
    profiles: dict[str, dict] = {}
    light_nodes: list[dict] = []
    for node in final_char_nodes:
        prof = {
            k: node[k]
            for k in (
                "identity",
                "status",
                "gender",
                "race",
                "citizenship",
                "maritalStatus",
                "baseOfOperations",
                "creators",
                *profile_keys,
            )
            if node.get(k)
        }
        profiles[node["id"]] = prof

        # Strip redundant/empty defaults from dc_graph.json (hydrated back in browser on load)
        default_url = f"https://dc.fandom.com/wiki/{node['wikiTitle'].replace(' ', '_')}"
        light = {}
        for k, v in node.items():
            if k in profile_keys:
                continue
            if k == "fullTitle" and v == node["wikiTitle"]:
                continue
            if k == "wikiUrl" and v == default_url:
                continue
            if v == "" or v == []:
                continue
            light[k] = v
        light_nodes.append(light)

    # Also compact sparse organization objects
    compact_orgs = []
    for org in team_nodes:
        compact_orgs.append({k: v for k, v in org.items() if v != "" and v != []})

    payload = {
        "meta": {
            "source": "https://dc.fandom.com/wiki/Category:Characters",
            "universe": "All DC Continuities",
            "characterCount": len(light_nodes),
            "organizationCount": len(compact_orgs),
            "relationshipEdgeCount": len(edges),
            "affiliationEdgeCount": len(team_edges),
            "categoryCounts": dict(cat_counts),
        },
        "nodes": light_nodes,
        "organizations": compact_orgs,
        "edges": edges,
        "affiliationEdges": team_edges,
        "clusters": clusters_meta,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    profiles_path = OUT_PATH.parent / "dc_profiles.json"
    with open(profiles_path, "w", encoding="utf-8") as f:
        json.dump(profiles, f, ensure_ascii=False, separators=(",", ":"))

    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    prof_mb = profiles_path.stat().st_size / (1024 * 1024)
    print(f"Built graph JSON at {OUT_PATH} ({size_mb:.2f} MB) + profiles ({prof_mb:.2f} MB)")
    print("Meta:", json.dumps(payload["meta"], indent=2))


if __name__ == "__main__":
    main()
