"""Kruti Dev 010 (legacy Hindi font) -> Unicode Devanagari.
Used once to turn the Hindi papers' text into real Hindi for the database."""
import re

PAIRS = [
    # multi-character sequences first
    ("Q+Z", "फ़्र"), ("vkS", "औ"), ("vks", "ओ"), ("v‚", "ऑ"), ("vk", "आ"), ("bZ", "ई"), ("b±", "ईं"), (",s", "ऐ"),
    ("Ùk", "त्त"), ("Ük", "श"), ("“k", "श"), ("”k", "श"),
    ("[+k", "ख़"), ("[+", "ख़्"), ("d+", "क़"), ("x+", "ग़"), ("t+", "ज़"), ("Q+", "फ़"), ("M+", "ड़"), ("<+", "ढ़"), ("j+", "ऱ"),
    ("Nî", "छ्य"), ("Vî", "ट्य"), ("Bî", "ठ्य"), ("Mî", "ड्य"), ("<î", "ढ्य"),
    ("Vª", "ट्र"), ("Mª", "ड्र"), ("Nª", "छ्र"),
    ("{k", "क्ष"), ("[k", "ख"), ("?k", "घ"), (".k", "ण"), ("Fk", "थ"), ("/k", "ध"), ("èk", "ध"),
    ("Hk", "भ"), ("'k", "श"), ('"k', "ष"), ("’k", "ष"), ("Ÿk", "त्त"),
    ("Dk", "क"), ("Xk", "ग"), ("Pk", "च"), ("Tk", "ज"), ("Rk", "त"), ("Uk", "न"), ("Ik", "प"), ("Ck", "ब"), ("Ek", "म"),
    ("Yk", "ल"), ("Ok", "व"), ("Lk", "स"), ("kW", "ॉ"), ("ks", "ो"), ("kS", "ौ"),
    # single characters
    ("v", "अ"), ("b", "इ"), ("m", "उ"), ("Å", "ऊ"), ("_", "ऋ"), (",", "ए"),
    ("ô", "क्क"), ("ä", "क्त"), ("Ø", "क्र"), ("—", "कृ"), ("–", "दृ"), ("ç", "प्र"), ("Á", "प्र"),
    ("d", "क"), ("D", "क्"), ("[", "ख्"), ("x", "ग"), ("X", "ग्"), ("?", "घ्"), ("³", "ङ"),
    ("p", "च"), ("P", "च्"), ("N", "छ"), ("t", "ज"), ("T", "ज्"), (">", "झ"), ("¥", "ञ"),
    ("V", "ट"), ("B", "ठ"), ("M", "ड"), ("<", "ढ"), (".", "ण्"),
    ("r", "त"), ("R", "त्"), ("F", "थ्"), (")", "द्ध"), ("n", "द"), ("/", "ध्"), ("è", "ध्"), ("u", "न"), ("U", "न्"),
    ("i", "प"), ("I", "प्"), ("Q", "फ"), ("¶", "फ्"), ("c", "ब"), ("C", "ब्"), ("H", "भ्"), ("e", "म"), ("E", "म्"),
    (";", "य"), ("¸", "य्"), ("j", "र"), ("y", "ल"), ("Y", "ल्"), ("G", "ळ"), ("o", "व"), ("O", "व्"),
    ("'", "श्"), ("“", "श्"), ("”", "श्"), ("Ü", "श्"), ('"', "ष्"), ("’", "ष्"), ("Ÿ", "त्त्"), ("l", "स"), ("L", "स्"), ("g", "ह"),
    ("{", "क्ष्"), ("=", "त्र"), ("K", "ज्ञ"), ("J", "श्र"), ("|", "द्य"), ("}", "द्व"), ("Ì", "द्द"), ("í", "द्द"),
    ("é", "न्न"), ("Í", "ट्ट"), ("Î", "ट्ठ"), ("Ï", "ड्ड"), ("Ö", "ड्ढ"), ("æ", "द्र"), ("#", "रु"), (":", "रू"),
    ("ª", "्र"), ("z", "्र"), ("î", "्य"),
    ("‚", "ॉ"), ("W", "ॉ"), ("k", "ा"), ("h", "ी"), ("q", "ु"), ("w", "ू"), ("`", "ृ"), ("s", "े"), ("S", "ै"),
    ("a", "ं"), ("¡", "ँ"), ("~", "्"), ("+", "़"),
    ("A", "।"), ("]", ","), ("¼", "("), ("½", ")"), ("&", "–"), ("%", ":"), ("ñ", "."), ("^", "‘"), ("*", "’"),
    ("Þ", "“"), ("ß", "”"), ("@", "/"), ("-", "."), ("¾", "="),
    ("å", "०"), ("ƒ", "१"), ("„", "२"), ("…", "३"), ("†", "४"), ("‡", "५"), ("ˆ", "६"), ("‰", "७"), ("Š", "८"), ("‹", "९"),
]
_keys = sorted({k for k, _ in PAIRS}, key=len, reverse=True)
_map = dict(PAIRS)
_rx = re.compile("|".join(re.escape(k) for k in _keys))

CONS = "कखगघङचछजझञटठडढणतथदधनपफबभमयरलळवशषसहक़ख़ग़ज़ड़ढ़फ़"
MATRA = "ािीुूृेैोौंँ़ॉ:"


def convert(s):
    out = _rx.sub(lambda m: _map[m.group(0)], s)
    # 'f' = ि is typed before the consonant: move it after the consonant cluster
    out = re.sub("f", "ि", out)
    res = list(out)
    i = 0
    while i < len(res):
        if res[i] == "ि":
            j = i + 1
            # skip half consonants (C + ्) then take the full consonant (+ nukta)
            while j + 1 < len(res) and res[j] in CONS and res[j + 1] == "्":
                j += 2
            if j < len(res) and res[j] in CONS:
                j += 1
                if j < len(res) and res[j] == "़":
                    j += 1
                if j < len(res) and res[j] == "्" and j + 1 < len(res) and res[j + 1] == "र":  # pra: प्रि
                    j += 2
                res.insert(j, "ि")
                del res[i]
                i = j
                continue
        i += 1
    out = "".join(res)
    # 'Z' = reph (र्) is typed after the syllable: move it before the syllable
    res = list(out)
    i = 0
    while i < len(res):
        if res[i] == "Z":
            j = i - 1
            while j >= 0 and res[j] in MATRA + "ि":
                j -= 1
            # include preceding half consonants of the same cluster
            while j - 2 >= 0 and res[j - 1] == "्" and res[j - 2] in CONS:
                j -= 2
            del res[i]
            res.insert(max(j, 0), "्")
            res.insert(max(j, 0), "र")
            i += 1
        i += 1
    out = "".join(res)
    out = out.replace("ाे", "ो").replace("ाै", "ौ").replace("ंु", "ुं")
    return out


if __name__ == "__main__":
    import sys
    print(convert(sys.stdin.read()))
