# Data (dataset card)

**Энд бодит кадастрын бүртгэл байхгүй.** `real_plots` нь хиймэл дагуулын зургаас зурсан бодит хэлбэр, бусад нь SAMPLE / synthetic өгөгдөл.

| Хавтас | Агуулга | Хаанаас |
|---|---|---|
| `sample_plots/*.json` | 5 газрын хил (метр) | Багийн зохиосон жишээ хэлбэрүүд |
| `sample_images/*.png` | Кадастр маягийн 3 зураг, 10 м масштабын шугамтай | `make_sample_images.py`-аар зурсан |
| `real_plots/osm_*.json` | Гэр хорооллын 15 **бодит** хашааны хүрээ, гудамжны тал | © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). `python -m app.ml.fetch_real_plots` |
| `real_plots/drawn_*.json` | Багийн өөрийн зурсан хашаа | Вэбийн газрын зураг, `LABELING=1` |
| `ml/v2/layouts_features.csv` | 300 layout-ын feature + rule_score | `python -m app.ml.build_rating_set` (seed=42) |
| `ml/v2/layouts.jsonl`, `ml/v2/rating_images/` | Тэдгээрийн geometry, үнэлэх зураг (оноо харуулаагүй) | мөн адил |
| `ml/v2/ratings_rater1..5.csv` | Багийн 5 гишүүний 1–5 үнэлгээ | **Хүний гараар** |
| `ml/layouts*`, `ml/rating_images/`, `ml/ratings_rater*.csv` | Хуучин 250 layout (гэр, жорлонгүй) | Ашиглагдахгүй |

## Plot JSON формат
```json
{"id": "plot_01", "name": "...", "note": "SAMPLE DATA ...", "boundary": [[x, y], ...]}
```
Метрээр, (0,0) нь зүүн дээд булан, y доош өснө. Дээд тал нь гудамж.

## ML dataset-ийн хязгаарлалт
- 300 layout бол жижиг dataset. Үнэлгээ нь 5 оюутны субъектив үзэл бодол бөгөөд мэргэжлийн архитекторын үнэлгээ биш.
- Layout-ын 13% нь стратегиар, 40% нь дүрэм баримталсан санамсаргүй, 47% нь зориуд хайнга байрлуулсан.
- Сургасан model "энэ баг ямар layout-ыг илүүд үздэг вэ"-г сурна. Ерөнхий "зөв төлөвлөлт"-ийг сурахгүй.
