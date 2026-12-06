"""Site-service choices and a user-adjustable irrigation estimate."""

from math import ceil, pi, sqrt

from shapely.geometry import Polygon


IRRIGATED = {"garden", "greenhouse"}
CITY_STANDARD = "https://uds.ub.gov.mn/standard-one?id=7"
WATER_LAW = "https://legalinfo.mn/mn/detail/8683"
UTILITY_LAW = "https://legalinfo.mn/mn/detail?lawId=531"


def with_water_storage(objects, settings):
    area = sum(obj["width"] * obj["length"] for obj in objects if obj["type"] in IRRIGATED)
    if settings is None or settings.water != "delivery" or not area or any(obj["type"] == "tank" for obj in objects):
        return objects
    liters = ceil(area * settings.irrigation_rate) * settings.storage_days
    # Model a storage pad with 0.35 m access around a conceptual 1.2 m tall tank.
    side = ceil((2 * sqrt(liters / (1200 * pi)) + .7) * 10) / 10
    return [*objects, {"type": "tank", "width": max(1.2, side), "length": max(1.2, side)}]


def assess_infrastructure(objects, settings):
    planted = [obj for obj in objects if obj["placed"] and obj["type"] in IRRIGATED]
    area = round(sum(Polygon(obj["polygon"]).area for obj in planted), 1)
    daily = ceil(area * settings.irrigation_rate)
    water = {
        "unknown": "Усны эх үүсвэрээ тодруулна уу. Төвлөрсөн холболт, зөөврийн ус ба нөөц савны боломжийг харьцуулна.",
        "network": "Усны байгууллагаас холболтын цэг, техникийн нөхцөл, усалгаанд ашиглах боломжийг тодруулна.",
        "delivery": "Нөөцөө ус хүргэлтийн хэмжээ, давтамжтай тулгаж, машины орцыг нягтална.",
        "well": "Мэргэжлийн байгууллагаар нөөц, ундарга, усны чанар, хамгаалалтын бүсийг нягтална. Өрөмдлөгийн зөвшөөрлийг аймаг, нийслэлийн байгаль орчны албанаас авна.",
    }[settings.water]
    sewer = {
        "unknown": "Бохирын шугам эсвэл бие даасан шийдлийн боломжийг тодруулна.",
        "network": "Холболтын цэг, түвшин, засвар үйлчилгээний зурвасыг техникийн нөхцөлөөр авна.",
        "onsite": "Хөрс, хөрсний ус, ундны усны эх үүсвэрийн хамгаалалт, соруулах машины орцыг шалгана.",
    }[settings.sewer]
    power = {
        "unknown": "Цахилгааны холболтын цэг, зөвшөөрөх чадлыг тодруулна.",
        "network": "Холболтын цэг, чадал, кабелийн хамгаалалтын зурвасыг техникийн нөхцөлөөр авна.",
        "onsite": "Ахуйн хэрэглээ, халаалт, усалгааны насосны ачааллаар бие даасан эх үүсвэрийн чадлыг тооцно.",
    }[settings.power]
    heat = {
        "unknown": "Төвлөрсөн дулааны боломж, бие даасан халаалтын чадлыг тодруулна.",
        "network": "Дулааны техникийн нөхцөл, холболтын цэгийг авна.",
        "onsite": "Дулаан алдагдал, дулааны эх үүсвэр, цахилгааны боломжит чадлыг хамтад нь тооцно.",
    }[settings.heat]
    return {"irrigated_area_m2": area, "liters_per_day": daily,
            "irrigation_rate": settings.irrigation_rate, "storage_days": settings.storage_days,
            "storage_liters": daily * settings.storage_days, "water": water, "sewer": sewer, "power": power, "heat": heat,
            "water_source_url": WATER_LAW if settings.water == "well" else UTILITY_LAW,
            "utilities_source_url": CITY_STANDARD}
