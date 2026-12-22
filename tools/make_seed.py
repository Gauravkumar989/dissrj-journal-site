"""Builds seed/papers.json for Vol. 13 No. 1 (January – March 2026) from the split PDFs.
Abstracts/keywords are taken from the PDFs' own text; Hindi Kruti Dev text is converted to Unicode."""
import json, re, subprocess, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from krutidev import convert

ROOT = pathlib.Path(__file__).resolve().parent.parent
PDFS = sorted((ROOT / "seed/pdfs").glob("*.pdf"))


def text(pdf, pages=2):
    t = subprocess.run(["pdftotext", "-l", str(pages), str(pdf), "-"], capture_output=True, text=True).stdout
    t = re.sub(r"Deepak : An International Research Journa.?\s*\n+\s*Page -\d+\s*", "", t)
    t = re.sub(r"Vol\.13 No\.1, January-March, 2026, indexed peer reviewed &\s*\nInternational Refereed Journal Impact Factor 6\.88\s*\n+\s*ISSN No\.2394-6563\s*", "", t)
    return t


def between(t, start, end):
    m = re.search(start, t, re.S)
    if not m:
        raise SystemExit(f"start not found: {start}")
    rest = t[m.end():]
    e = re.search(end, rest, re.S)
    return (rest[:e.start()] if e else rest).strip()


def tidy(s):
    s = re.sub(r"-\n(?=[a-z])", "", s)            # word-break hyphens
    paras = [re.sub(r"\s*\n\s*", " ", p).strip() for p in re.split(r"\n\s*\n", s)]
    merged = []
    for p in (p for p in paras if p):
        if merged and not re.search(r"[.।?!”\"]$", merged[-1]):
            merged[-1] += " " + p          # page/column break in the middle of a sentence
        else:
            merged.append(p)
    s = "\n\n".join(merged)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\s+([,.;:।])", r"\1", s)
    return s.strip()


def kw(s):
    s = tidy(s).rstrip(".।")
    return ", ".join(x.strip() for x in re.split(r"[;,]", s) if x.strip())


def quotes(s):  # Latin double quotes inside Kruti text come out as ष्
    s = re.sub(r"(^|[\s(])ष्(?=\S)", r"\1“", s)
    return re.sub(r"(?<=\S)ष्(?=[\s,.।)]|$)", "”", s)


EN_ABS = r"(?i)abstract\s*:?\s*"
EN_KW = r"(?i)\n\s*Key ?words\s*:?\s*"
EN_END = r"\n\s*(?:I\.\s*\n\s*)?(?:\d\.\s*)?(?:INTRODUCTION|Introduction|Literature Review)|\nGender has been"

P = [  # (no., title, authors, affiliation, subject, language, type, pages)
 (1, "Negotiating Gender, Culture, and Community: Social Determinants of Women’s Sports Participation in Haryana",
  "Sonia Devi, Dr. Sanjeev",
  "Sonia Devi — Ph.D. Research Scholar, Department of Physical Education, M.D. University, Rohtak\nDr. Sanjeev — Associate Professor, Department of Physical Education, M.D. University, Rohtak",
  "Physical Education", "English", "Research Paper", "1–5"),
 (2, "Beyond Binaries: Rethinking Gender Equality and Justice in India", "Manasvi Nain, Dr. Suman Nain",
  "Manasvi Nain — Student (B.A. LL.B. Hons), SOL, Bennett University\nDr. Suman Nain — Assistant Professor, S.J.K. College, Kalanaur",
  "Law", "English", "Research Paper", "6–13"),
 (3, "महात्मा गांधी राष्ट्रीय ग्रामीण रोजगार गारंटी अधिनियम और महिला सशक्तिकरण: हरियाणा राज्य का एक विश्लेषणात्मक अध्ययन",
  "नगीना, डॉ. सोनिका",
  "नगीना — राजनीतिक विभाग, बाबा मस्तनाथ विश्वविद्यालय, अस्थल बोहर, रोहतक\nडॉ. सोनिका (शोध-निर्देशक) — सहायक प्रोफेसर, राजनीतिक विभाग, बाबा मस्तनाथ विश्वविद्यालय, अस्थल बोहर, रोहतक",
  "Political Science", "Hindi", "Research Paper", "14–19"),
 (4, "Panchayat and Sustainable Development Goals (SDGs): A Review in Haryana Context", "Dr. Sonika, Akash Chabbra",
  "Dr. Sonika — Assistant Professor, Dept. of Political Science & Public Administration, BMU, Asthal Bohar, Rohtak\nAkash Chabbra — Research Scholar, Dept. of Political Science & Public Administration, BMU, Asthal Bohar, Rohtak",
  "Public Administration", "English", "Review Article", "20–25"),
 (5, "Occupational Stress and Its Management in District Court Libraries in the Era of Globalisation", "Naveen, Dr. Sheela Dabas",
  "Naveen — Research Scholar, Baba Mastnath University, Asthal Bohar, Rohtak\nDr. Sheela Dabas — Supervisor, Baba Mastnath University, Asthal Bohar, Rohtak",
  "Library Science", "English", "Research Paper", "26–31"),
 (6, "श्वेत क्रांति 2.0: सहकारिता आधारित डेयरी विकास, ग्रामीण अर्थव्यवस्था एवं महिला सशक्तिकरण का विश्लेषण", "विक्रम सिंह, ज्योति",
  "विक्रम सिंह — सहायक प्रोफेसर, भूगोल विभाग, जीसीडब्ल्यू गोहाना, सोनीपत\nज्योति — एम.एससी. भूगोल, प्रथम वर्ष, जीसीडब्ल्यू गोहाना, सोनीपत",
  "Geography", "Hindi", "Research Paper", "32–37"),
 (7, "भारतीय राजनीति व्यवस्था में केंद्र व राज्य संबंध पर विश्लेषणात्मक अध्ययन", "मोनू भारद्वाज, डॉ. अरुण कुमार",
  "मोनू भारद्वाज — शोधार्थी, राजनीति विज्ञान विभाग, बुंदेलखंड विश्वविद्यालय, झांसी, उत्तर प्रदेश\nडॉ. अरुण कुमार — सहायक प्रोफेसर (राजनीति विज्ञान), राजकीय महिला महाविद्यालय, झांसी, उत्तर प्रदेश",
  "Political Science", "Hindi", "Research Paper", "38–43"),
 (8, "Women’s Political Participation in Haryana: A Study of Gender-Based Inequalities", "Kavita, Dr. Suman",
  "Kavita — Research Scholar, Dept. of Geography, M.D.U., Rohtak\nDr. Suman — Asst. Professor, Dept. of Geography, Sat Jinda Kalyana (PG) College, Kalanaur",
  "Geography", "English", "Research Paper", "44–50"),
 (9, "भाषायी विविधता एवं क्षेत्रीय भाषाओं का तुलनात्मक अध्ययन", "डॉ. सुप्रिया", "डॉ. सुप्रिया — हिन्दी",
  "Hindi", "Hindi", "Research Paper", "51–52"),
 (10, "पंडित जवाहरलाल नेहरू का भारतीय विदेश नीति में योगदान का अध्ययन", "Seema",
  "Research Scholar, Department of Political Science, Sunrise University, Alwar, Rajasthan",
  "Political Science", "Hindi", "Research Paper", "53–55"),
 (11, "Gender, Power, and Identity: A Literary Perspective", "Dr. Manju Rani",
  "Assistant Professor, Department of English, Gaur Brahman Degree College, Rohtak",
  "English", "English", "Research Paper", "56–59"),
 (12, "कबीर के विचारों की वर्तमान में प्रासंगिकता", "Sandeep Kala",
  "M.A. Hindi (Pandit Deendayal Upadhyaya Shekhawati University, Sikar), Pilani, Jhunjhunu (Raj.)",
  "Hindi", "Hindi", "Research Paper", "60–62"),
 (13, "हरियाणा में खाप पंचायतें और स्त्री स्वायत्तता", "अनिल कुमार, डॉ. ममता देवी",
  "अनिल कुमार — शोधार्थी, राजनीति विज्ञान विभाग, महर्षि दयानन्द विश्वविद्यालय, रोहतक\nडॉ. ममता देवी — सहायक आचार्य, राजनीति विज्ञान विभाग, महर्षि दयानन्द विश्वविद्यालय, रोहतक",
  "Political Science", "Hindi", "Research Paper", "63–69"),
 (14, "Changing Pattern of Agricultural Land Use: Conceptual Perspectives, Emerging Challenges and Sustainability Concerns with Special Reference to Haryana and Jhajjar District",
  "Ms. Meenu, Dr. Kapoor Singh",
  "Ms. Meenu — Research Scholar, Department of Geography, BMU, Rohtak\nDr. Kapoor Singh — Professor, Department of Geography, BMU, Rohtak",
  "Geography", "English", "Research Paper", "70–75"),
 (15, "Agricultural Land Use and Cropping Pattern Transformation in Haryana: A Geographical Analysis (2005–2020)",
  "Ms. Rekha, Dr. Krishan Dutt, Dr. Neha Yadav",
  "Ms. Rekha — Former Assistant Professor, Department of Geography, Vaish College, Rohtak, Haryana\nDr. Krishan Dutt — Assistant Professor, Department of Geography, Indira Gandhi University, Meerpur (Rewari), Haryana\nDr. Neha Yadav — Assistant Professor, Department of Geography, Indira Gandhi University, Meerpur (Rewari), Haryana",
  "Geography", "English", "Research Paper", "76–90"),
 (16, "कर्म-सिद्धांत की आधुनिक विवेचना", "डॉ. प्रवीण शर्मा",
  "सहायक आचार्य, श्री लाल नाथ हिन्दू महाविद्यालय, रोहतक", "Philosophy", "Hindi", "Research Paper", "91–93"),
 (17, "हरियाणा के चुनाव घोषणा पत्रों में कृषि एवं किसान कल्याण नीतियों का तुलनात्मक अध्ययन", "Devraj, Dr. Ashok",
  "Devraj — Research Scholar, Political Science, Sunrise University, Alwar (Rajasthan)\nDr. Ashok — Assistant Professor, Political Science",
  "Political Science", "Hindi", "Research Paper", "94–99"),
 (18, "Community to Constitution Based Local Governance in India", "Anjali",
  "Research Scholar, Department of Geography, M.D.U., Rohtak",
  "Political Science", "English", "Research Paper", "100–107"),
]

# Paper 10: the PDF's Hindi font does not copy out correctly, so the abstract was typed from the page.
ABS10 = ("स्वतंत्र भारत की विदेश नीति को जवाहरलाल नेहरू की दृष्टि, सिद्धांतों और नेतृत्व ने गहराई से प्रभावित किया। वे न केवल भारत के पहले प्रधानमंत्री थे, बल्कि विदेश मंत्री के रूप में भी उन्होंने देश के अंतरराष्ट्रीय संबंधों की नींव रखी। "
         "1947 में स्वतंत्रता के बाद भारत की विदेश नीति को एक स्पष्ट दिशा देने में उनका योगदान अत्यंत महत्वपूर्ण रहा। उनकी विदेश नीति की आधारशिला शांति, पारस्परिक सम्मान, उपनिवेशवाद का विरोध, अंतरराष्ट्रीय सहयोग और राष्ट्रों के बीच संप्रभु समानता जैसे सिद्धांतों पर आधारित थी। "
         "नेहरू का सबसे महत्वपूर्ण योगदान गुटनिरपेक्ष नीति का निर्माण और उसे सशक्त बनाना था, जिसके माध्यम से भारत शीतयुद्ध के दौरान अमेरिका और सोवियत संघ के नेतृत्व वाले दो प्रमुख शक्तिगुटों से अलग रहते हुए स्वतंत्र विदेश नीति अपनाने में सक्षम हुआ। "
         "उन्होंने पंचशील सिद्धांतों के माध्यम से शांतिपूर्ण सह-अस्तित्व को बढ़ावा दिया और एशिया व अफ्रीका के उपनिवेशवाद-विरोधी आंदोलनों का समर्थन किया। उनका दृष्टिकोण विश्व शांति को बनाए रखते हुए भारत के राष्ट्रीय हितों और रणनीतिक स्वायत्तता की रक्षा करना था। "
         "उनके कूटनीतिक प्रयासों के माध्यम से भारत को अंतरराष्ट्रीय स्तर पर एक शांतिप्रिय और जिम्मेदार राष्ट्र के रूप में पहचान मिली। यह अध्ययन नेहरू के विदेश नीति में योगदान का विश्लेषण करता है तथा यह मूल्यांकन करता है कि उनके विचार, सिद्धांत और कूटनीतिक रणनीतियाँ किस प्रकार भारत की बाह्य संबंध प्रणाली को प्रभावित करती हैं और आज भी आधुनिक विदेश नीति को दिशा प्रदान करती हैं।")
KW10 = "विदेश नीति, पंचशील, गुटनिरपेक्षता, शांतिपूर्ण समाधान"

HI_RULES = {  # start of abstract, end of abstract, keywords start, keywords end
    3: (r"सार \(।इेजतंबज\) :", r"\nमुख्य शब्द :", r"मुख्य शब्द :", r"\nप्रस्तावना"),
    6: (r"साराश :", r"\nमुख्य शब्द :", r"मुख्य शब्द :", r"\n1 परिचय"),
    7: (r"सारांश :", r"\nमुख्य शब्द", r"मुख्य शब्द\s*:?", r"\n(?:प्रस्तावना|परिचय|भूमिका)"),
    9: (r"सारांश :", r"\nलक्ष्य", None, None),
    12: (r"शोध सार:", r"\nपरिचय", None, None),
    13: (r"सार :–", r"\n(?:मुख्य शब्द|बीज शब्द|कुंजी शब्द)", r"(?:मुख्य शब्द|बीज शब्द|कुंजी शब्द)\s*:?–?", r"\s*1ण्\s*परिचय|\n(?:प्रस्तावना|परिचय|भूमिका)"),
    17: (r"सारांश :", r"\n(?:मुख्य शब्द|कीवर्ड)", r"(?:मुख्य शब्द|कीवर्ड)\s*:?", r"\n(?:प्रस्तावना|परिचय|भूमिका|1)"),
}
FIX = {  # English words inside Kruti text that the converter turned into Devanagari
    "(ॉवउमद’े।नजवदवउल)": "(Women’s Autonomy)",
}

out = []
for (n, title, authors, aff, subj, lang, ptype, pages), pdf in zip(P, PDFS):
    assert pdf.name.startswith(f"{n:02d}_"), (n, pdf.name)
    abstract = keywords = ""
    if lang == "English":
        t = text(pdf)
        body = between(t, EN_ABS, EN_KW)
        abstract = tidy(body)
        keywords = kw(between(t, EN_KW, EN_END))
    elif n == 10:
        abstract, keywords = ABS10, KW10
    elif n in HI_RULES:
        a0, a1, k0, k1 = HI_RULES[n]
        t = convert(text(pdf, 3))
        abstract = quotes(tidy(between(t, a0, a1)))
        if k0:
            keywords = kw(between(t, k0, k1))
    abstract = re.sub(r"(ं|ैं)रू(?=\s)", r"\1:", abstract)
    keywords = re.sub(r"^रू\s*", "", keywords)
    for bad, good in FIX.items():
        abstract = abstract.replace(bad, good)
    out.append(dict(file=pdf.name, sort_order=n, title=title, authors=authors, affiliation=aff, abstract=abstract,
                    keywords=keywords, subject=subj, language=lang, paper_type=ptype, pages=pages,
                    volume="Vol. 13", issue_no="1", period="January – March", year="2026"))

(ROOT / "seed/papers.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
for p in out:
    print(p["sort_order"], len(p["abstract"]), "| KW:", p["keywords"][:70], "|", p["abstract"][-60:].replace("\n", " "))
