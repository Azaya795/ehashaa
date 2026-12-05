# eHashaa — Хашааны төлөвлөлт

SmartPlot-ийн төлөвлөлтийн алгоритмаар хашааны гурван хувилбар гаргаж, эргүүлж хардаг 3D загвар болон хэмжээс бүхий дээрээс харсан зурагт үзүүлнэ.

- Модон хашааны зам талд машины 3.5 м гол хаалга, явган хүний 1 м туслах хаалгыг байрлуулж, дотогш нээгдэх зайг чөлөөтэй үлдээнэ. Эдгээр нь загварын сонгосон өргөнүүд.
- Гэрийг боломжтой хойд хэсэгт гаргаж, үүдийг урагш харуулна. Модон жорлонг сонголтоор нэмж, төлөвлөгөөнд байгаа гэр, байшингаас 8 м зай, бүхээгийн эргэн тойронд 0.5 м хаяавч тооцно. Гаднах худаг, ус, үер, салхи ба хөршийн нөхцөлийг газар дээр нягтална. [MNS 5924:2015](https://baigal.gs.gov.mn/wp-content/uploads/2023/06/MNS-5924-FULL.pdf#page=10)
- `POST /api/layouts/fit` сонгосон зүйлсийн хамт багтах жишиг хэмжээнүүдийг буцаана. Стандарт горимд барилгажилтын хувь, ногоон талбайн шаардлагыг Улаанбаатарын жишгээр харуулна. [UCS 1105B:2023](https://uds.ub.gov.mn/standard-one?id=7)

| Давхарга | Технологи | Тайлбар |
|---|---|---|
| Layout үүсгэх | Shapely, grid search | **Geometry / дүрэмд суурилсан** алгоритм. ML биш |
| Layout үнэлэх | scikit-learn RandomForestRegressor | Багийн гишүүдийн **хүний үнэлгээ** дээр сургана |
| Норм дүрэм | `durem/` PDF → R1–R12 дүрэм (`app/regulations.py`) | Зай, барилгажилт ≤40/30%, ногоон ≥30% г.м. layout үүсгэх ба шалгахад ашиглана |
| Норм дүрмийн хайлт (RAG) | pypdf → TF-IDF хайлт → Claude | PDF-ээс олдсон хэсгийг иш татаж хариулна |
| Тайлбар | Claude эсвэл Gemini API → template fallback | Норм дүрэм + хэмжилтэд тулгуурлана; эх сурвалж UI дээр үргэлж харагдана |
| Кадастрын зураг | Tesseract.js, OpenCV | Зурагт бичсэн нэгж талбарын булангийн солбицол, EPSG-г браузер дээр уншиж баталгаажуулна. Булангийн мөрийг нэмж, хасаж болно. Солбицолгүй зурагт хил зурж масштабыг гараар тохируулна |
| Өндөржилт, орц | Copernicus GLO-30, OpenStreetMap | Ерөнхий налуу болон ойролцоох зам руу харсан боломжит талыг тооцно. Хэрэглэгч орцын талыг баталгаажуулна |
| Backend | FastAPI + SQLite | `http://localhost:8000/docs` |
| Frontend | React (Vite), Three.js, SVG | `http://localhost:5173` |

## 1. Шаардлагатай програм
- Python **3.11 эсвэл 3.12**
- Node.js **22 LTS** (≥ 22.12)
- Git

## 2. Анх удаа суулгах (нэг л удаа)

### Backend
Mac:
```bash
cd backend
python3.11 -m venv .venv          # эсвэл python3.12
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # Claude/Gemini key байвал .env дотор бичнэ
```
Windows (PowerShell):
```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```
> PowerShell "running scripts is disabled" гэвэл нэг удаа: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

### Frontend
```bash
cd frontend
npm install
```

## 3. Ажиллуулах (2 terminal хэрэгтэй)

**Terminal 1: backend**
```bash
cd backend
source .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
uvicorn app.main:app --reload
```
Шалгах: http://localhost:8000/api/health → `{"status":"ok", ...}`

**Terminal 2: frontend**
```bash
cd frontend
npm run dev
```
Нээх: http://localhost:5173. Эхний туршилтад **Жишээ газар** сонгоод **Төлөвлөлт гаргах** дээр дар. Бодит зурагтай турших бол **Кадастр** хэсэгт зураг уншуулж, солбицлоо баталгаажуулаад орцын талыг сонго.

## 4. Тест
```bash
cd backend
source .venv/bin/activate
pytest -q
```

## 5. ML model сургах (Day 4–5)
1. Rating dataset аль хэдийн үүссэн байгаа: `data/ml/rating_images/` (250 зураг), `data/ml/ratings_rater1..5.csv`.
   **Дахин бүү үүсгээрэй.** Дахин үүсгэвэл таны үнэлгээ өөр зурагтай тохирохгүй болно.
2. Гишүүн бүр өөрийн `ratings_raterN.csv`-г нээж, `data/ml/RATING_GUIDE.md`-ийн дагуу `rating` баганыг 1–5 оноогоор бөглөнө.
3. Сургах:
   ```bash
   cd backend
   python -m app.ml.train_model
   ```
4. `backend/models/layout_rf.joblib` үүснэ. Backend-ийг restart хийх шаардлагагүй.
   UI дээр "ML model: сургасан" гэж гарна.

## 6. AI тайлбар: Claude эсвэл Gemini (заавал биш)
`backend/.env` файлд **аль нэг** key-г бичээд backend-ийг restart хийнэ:

| AI | Key авах | `.env` мөр | Төлбөр |
|---|---|---|---|
| Claude | https://console.anthropic.com → API Keys | `ANTHROPIC_API_KEY=sk-ant-...` | Төлбөртэй (кредит цэнэглэнэ) |
| Gemini | https://aistudio.google.com | `GEMINI_API_KEY=...` | Үнэгүй хязгаартай |

Хоёулангийнх нь key байвал `AI_PROVIDER=claude` эсвэл `AI_PROVIDER=gemini` гэж сонгоно (хоосон бол Claude-ыг ашиглана).
UI дээрх "AI-аар тайлбарлуулах" checkbox-ыг чагтлахад AI ажиллана.
Key байхгүй, кредит дууссан, интернэтгүй зэрэг ямар нэг алдаа гарвал систем автоматаар **template тайлбар** ашиглаж, үүнийгээ UI дээр шошгоор харуулна.
`.env` файлыг **хэзээ ч commit хийхгүй** (`.gitignore`-д орсон).

Claude-ийн тайлбар **structured outputs** (JSON schema)-аар ирдэг тул хариу үргэлж зөв JSON байна. Хурдан харагдуулахын тулд UI эхлээд layout + template тайлбарыг (<1 сек) харуулж, дараа нь `/api/layouts/explain`-ээр Claude-ийн тайлбарыг (~30 сек) авч солино.

## 6.1 Норм дүрмийн сан (durem PDF)
`durem/` хавтсанд норм дүрмийн PDF-үүд байна (~72MB, git-д орсон). Хайлтын индексийг нэг удаа үүсгэнэ:
```bash
cd backend && source .venv/bin/activate
python -m app.rag build      # → data/regulations/chunks.jsonl
```
- Layout үүсгэлт: стандарт горимд R1–R5 зай (байшин ↔ гудамж 5 м / дотор зам 3 м, хөрш 3 м, гараж ↔ хөрш 1 м, гараж ↔ цонх 6 м), R6 барилгажилт, R7 ногоон ≥30% хэрэгжинэ. Заалт бүрийн эх сурвалжийг `GET /api/rules`-ээс харна.
- "Норм дүрмээс асуух" хэсэг: асуултад хамгийн ойр PDF хэсгүүдийг олж Claude-аар [1], [2] иш татсан хариулт гаргана. Скан хийсэн (текстгүй) PDF-үүд индекст ороогүй.

## 7. Түгээмэл алдаа
| Алдаа | Шийдэл |
|---|---|
| `ModuleNotFoundError: No module named 'app'` | `backend` хавтас дотроос ажиллуулна |
| `uvicorn: command not found` | venv идэвхжээгүй байна: `source .venv/bin/activate` |
| UI дээр "Backend-д холбогдож чадсангүй" | Terminal 1-д backend ажиллаж байгааг шалгана |
| `Address already in use` (8000) | Хуучин backend-ээ хаах, эсвэл `--port 8001` + `frontend/.env`-д `VITE_API_URL=http://localhost:8001` |
| `npm: command not found` | Node.js суулгаад terminal-аа дахин нээнэ |

## 8. Folder бүтэц
```
backend/app/        FastAPI, geometry, metrics, explainer, database
backend/app/ml/     features, rating set builder, training, predictor
backend/tests/      pytest
frontend/src/       React UI (components/)
data/sample_plots/  SAMPLE газрын JSON (бодит кадастр биш)
data/sample_images/ SAMPLE кадастр маягийн зураг (бодит биш)
data/ml/            ML rating dataset
docs/               API гэрээ, диаграм, баримт
```

## 9. Хязгаарлалт (шударгаар)
- Гудамжны талыг хэрэглэгч сонгоно (дээд/доод/зүүн/баруун); хойд зүг = зургийн дээд тал гэж үзнэ (нарны гэрлийн R9).
- Объектууд нь тэгш өнцөгт хэлбэртэй бөгөөд 0° эсвэл 90° эргэлттэй байна.
- R1–R8-ыг хэмжиж шалгана; R9 мэдээллийн чанартай; R10–R12 (мод, хөршийн цонх, өндөр) **шалгагдаагүй** гэж шударгаар харуулна. Энэ нь албан ёсны зураг төслийн магадлалыг орлохгүй.
- ML model ~250 layout, 5 хүний үнэлгээн дээр сурсан тул жижиг, субъектив dataset юм. Үр дүнг `backend/models/model_report.json`-оос харна уу.
