"""
Mongolian building/planning rules used by SmartPlot AI (Member 1 + 4).

Each rule keeps its source (document and clause) so the UI and the AI can cite it.

IMPORTANT assumptions (shown to the user, too):
  - Without an entered red line, frontage setbacks are preliminary estimates.
  - North is UP on the map (normal for cadastral maps).
  - Neighbour buildings are unknown, so rules about neighbour windows cannot be checked.
"""
from dataclasses import dataclass, field

DOCS = {
    "UCS1105B": "UCS 1105B:2023 Амины орон сууцны төлөвлөлт, ашиглалтад тавигдах шаардлага",
    "BD30-101-05": "БД 30-101-05 Цөөн давхар сууц барих газрын төлөвлөлт – зохион байгуулалт, барилгажуулалт",
    "BNbD30-01-24": "БНбД 30-01-24 Хот, суурины төлөвлөлт, барилгажилтын норм ба дүрэм (2024, төсөл)",
    "BNbD31-05-05": "БНбД 31-05-05 Нэг айлын сууц",
    "UCS1101C": "UCS 1101C:2025 Эрчим хүчний хэмнэлттэй амины орон сууцны жишиг зураг төсөл",
    "MNS5924": "MNS 5924:2015 Нүхэн жорлон, угаадсны нүх. Техникийн шаардлага",
}

TOILET_DWELLING_DISTANCE = 8.0
TOILET_WELL_DISTANCE = 25.0
NEIGHBOR_WINDOW_DISTANCE = 6.0  # R11
TOILET_APRON_M = 0.5  # MNS 5924:2015 §6.5.1
TOILET_SOURCE_URL = "https://baigal.gs.gov.mn/wp-content/uploads/2023/06/MNS-5924-FULL.pdf#page=10"

# id -> rule. "text" is a short quote/paraphrase of the clause.
RULES = {
    "R1": {"title": "Байшин гудамжны улаан шугамаас ≥5 м (нэвтрэх замаас ≥3 м)",
           "source": "UCS1105B 7.2; UCS1101C 16.3; BD30-101-05 4.3.2",
           "text": "Амины болон хэд хэдэн айлын сууцны барилгыг гудамжны улаан шугамаас 5 м-ээс багагүй, "
                   "нэвтрэх замын улаан шугамаас 3 м-ээс багагүй зайд төлөвлөнө."},
    "R2": {"title": "Аж ахуйн барилга (гараж) улаан шугамаас ≥5 м",
           "source": "BD30-101-05 4.3.2",
           "text": "Аж ахуйн зориулалттай барилгаас гудамж, замын улаан шугам хүртэлх зайг 5 м-ээс багагүйгээр төлөвлөнө."},
    "R3": {"title": "Байшингаас хөршийн хил хүртэл ≥3 м",
           "source": "BD30-101-05 4.3.4",
           "text": "Төлөвлөж буй барилгаас хажуу айлын эдэлбэр газрын хил хүртэлх зай: амины сууц, 1-2 айлын сууцнаас 3 м."},
    "R4": {"title": "Гараж, халуун усны байр зэрэг ахуйн барилгаас хөршийн хил хүртэл ≥1 м",
           "source": "BD30-101-05 4.3.4",
           "text": "Ахуйн бусад барилгаас (халуун усанд орох байр, гараж г.м) хөршийн хил хүртэл 1 м."},
    "R5": {"title": "Сууцны цонхноос гараж/туслах барилгын хана хүртэл ≥6 м",
           "source": "BNbD30-01-24 6.4 тайлбар; UCS1105B 7.7",
           "text": "Нам давхар барилгын сууцны өрөө, гал тогооны цонхноос туслах аж ахуй, гарааж, халуун усны "
                   "барилгын хана хүртэлх зай эрүүл ахуйн шаардлагын дагуу 6.0 м-ээс багагүй байна."},
    "R6": {"title": "Барилгажилтын эзлэх хувь: ≤700 м² газарт ≤40%, түүнээс дээш ≤30%",
           "source": "UCS1105B 7.1 (Хүснэгт 2); UCS1101C 16.2 (Хүснэгт 3)",
           "text": "Барилгажилтын талбайн хэмжээг эдэлбэр газрын нийт талбайн 30-40 хувь байхаар тогтооно: "
                   "700 м² хүртэл газарт 40% хүртэл, 701 м²-ээс дээш газарт 30% хүртэл."},
    "R7": {"title": "Ногоон байгууламж (зүлэг) газрын ≥30%",
           "source": "UCS1105B 17.1 (Хүснэгт 5), 17.2",
           "text": "Эдэлбэр газрын 30%-аас багагүй хувьд зүлэгжүүлсэн талбай байна. Гадна тохижилт 700 м² хүртэл "
                   "газарт ≥60%, түүнээс дээш ≥70%."},
    "R8": {"title": "Автомашины зогсоол эдэлбэр газрын хил дотор",
           "source": "UCS1105B 5.9, 15.2; BD30-101-05 3.2.7",
           "text": "Автомашины зогсоолыг барилгажуулах талбайн хил хязгаар дотор төлөвлөнө."},
    "R9": {"title": "Байшингийн гол нүүр, том цонх өмнө зүгт (нарны тал нээлттэй)",
           "source": "UCS1101C 6.1.1 (Зураг 1); UCS1105B 4.12, 7.8",
           "text": "Гол нүүр тал болон том цонхнууд өмнө зүгт харсан байна. Өрөөний цонхоор өдөрт нарны шууд "
                   "тусгал 3 цагаас багагүй байна. Байшин зүүн-баруун чиглэлдээ урт байх нь ашигтай."},
    "R10": {"title": "Мод барилгын хананаас ≥5 м, бут ≥2 м; ≥3 мод тарих",
            "source": "UCS1105B 17.3, Хүснэгт 6",
            "text": "Зүлэгжүүлсэн талбайд 3 ба түүнээс дээш мод тарина. Модны их бие барилгын гадна хананаас 5 м, "
                    "бут сөөг 2 м зайтай."},
    "R11": {"title": "Хөрш айлын барилга хүртэл цонхноос ≥6 м",
            "source": "UCS1105B 7.7; BD30-101-05 4.3.8",
            "text": "Амины сууцны өрөөний цонхноос зэргэлдээ эдэлбэр газарт байрлах хөрш айлын сууцны хана ба "
                    "туслах барилга хүртэлх зай 6 м-ээс багагүй."},
    "R12": {"title": "Сууц ≤10 м, туслах барилга ≤4.8 м өндөр",
            "source": "UCS1105B 4.4",
            "text": "Сууцны барилгын зөвшөөрөгдөх дээд өндөр 10 м, хашаан доторх туслах барилгынх 4.8 м."},
    "R13": {"title": "Нүхэн жорлонгоос гэр, амины сууц хүртэл 8 м",
            "source": "MNS 5924:2015 §8.4, Хүснэгт 2",
            "text": "Жорлонг ноёлох салхины доод талд байрлуулж, гэр ба амины сууцнаас 8 м, ус түгээх цэг ба гүний худгаас 25 м, усны эх үүсвэр ба голын эргээс 200 м-ээс багагүй зай барина."},
    "R14": {"title": "Нүхэн жорлонгийн орчны нөхцөл",
            "source": "MNS 5924:2015 §6.8, §7.4, §8.3–8.4",
            "text": "Үерийн ус буудаг болон нийтийн эзэмшлийн газрыг хасаж, усны цэг, хөрс, хөршийн барилга ба ноёлох салхины чиглэлийг нягтална."},
    "R15": {"title": "Нүхэн жорлонгоос худаг хүртэл 25 м",
            "source": "MNS 5924:2015 §8.4, Хүснэгт 2",
            "text": "Нүхэн жорлонгоос ус түгээх цэг ба гүний худаг хүртэл 25 м-ээс багагүй зай барина."},
}

# Typical house footprints from the reference designs (UCS1101C figures 3-14), m².
TYPICAL_HOUSES_M2 = [50, 60, 80, 100, 130]

BUILDINGS = ("house", "garage", "ger", "greenhouse", "toilet")
OPEN_USES = ("parking", "green", "garden", "waste", "playground", "basketball", "tank", "well")
PLAY_USES = {"basketball", "playground"}


@dataclass
class Constraints:
    """Everything the generator and the checker must respect, for one request."""
    mode: str = "standard"          # "standard" = Mongolian norms, "custom" = user's own numbers
    street_side: str = "top"        # top | bottom | left | right
    street_kind: str = "street"     # street (5 m) | access (3 m)  -> rule R1
    min_spacing: float = 2.0        # user's general gap between objects
    setback: float = 1.5            # custom mode only: same gap from every fence
    edge: dict = field(default_factory=dict)
    entrance_clearances: tuple = ()
    frontage: tuple = ()
    vehicle_gate: tuple = ()
    red_line: tuple = ()
    neighbors: tuple = ()           # neighbour building polygons from OpenStreetMap -> rule R11

    def __post_init__(self):
        if self.mode == "standard":
            house_street = 5.0 if self.street_kind == "street" else 3.0
            # (distance from STREET edge, distance from NEIGHBOUR edges) per object type
            self.edge = {
                "house": (house_street, 3.0),   # R1, R3
                "garage": (5.0, 1.0),           # R2, R4
                "parking": (0.0, 0.0),          # R8: only needs to be inside the plot
                "green": (0.0, 0.0),
                # Conservative planning buffers. These objects need a separate project review.
                "ger": (house_street, 3.0),
                "greenhouse": (5.0, 1.0),
                "toilet": (5.0, 1.0),
                "garden": (0.0, 0.5),
                "waste": (0.0, 0.5),
                "playground": (1.0, 1.0),
                "basketball": (1.0, 1.0),
                "tank": (0.0, 0.5),
                "well": (1.0, 1.0),
            }
        else:
            self.edge = {t: (self.setback, self.setback) for t in (*BUILDINGS, *OPEN_USES)}

    def pair_gap(self, a, b):
        """Minimum distance between two objects of types a and b."""
        pair = {a, b}
        if "toilet" in pair and pair & {"house", "ger"}:
            return max(self.min_spacing, TOILET_DWELLING_DISTANCE)
        if pair == {"toilet", "well"}:
            return max(self.min_spacing, TOILET_WELL_DISTANCE)  # R15
        # Layout allowances for separating vehicle movement and sanitary uses from play.
        if pair & PLAY_USES and pair & {"waste", "toilet", "parking", "garage"}:
            return max(self.min_spacing, 2.0)
        if pair & {"garden", "greenhouse", "tank"} and pair & {"waste", "toilet"}:
            return max(self.min_spacing, 3.0)
        if self.mode != "standard":
            return self.min_spacing
        if pair == {"house", "garage"}:
            return 6.0                      # R5
        if pair == {"garage", "parking"}:
            return 0.0                      # parking in front of the garage is normal
        if "green" in pair:
            return 1.0                      # walkway around the lawn
        return self.min_spacing

    def coverage_limit_pct(self, land_area):
        return 40.0 if land_area <= 700 else 30.0  # R6

    green_target_pct = 30.0  # R7
