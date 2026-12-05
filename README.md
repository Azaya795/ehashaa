# SmartPlot AI – AI-based Land 2D Planning System

Газрын хил дотор байшин, гараж, зогсоол, ногоон талбайн 2D байршлын 3 хувилбар үүсгэж, үнэлж, харьцуулдаг web систем (Capstone demo).

| Давхарга | Технологи | Тайлбар |
|---|---|---|
| Layout үүсгэх | Shapely, grid search | **Geometry / дүрэмд суурилсан** алгоритм. ML биш |
| Layout үнэлэх | scikit-learn RandomForestRegressor | Багийн гишүүдийн **хүний үнэлгээ** дээр сургана |
| Тайлбар | Gemini API → template fallback | Эх сурвалж нь UI дээр үргэлж харагдана |
| Зураг | OpenCV | Хил **санал болгоно**, хэрэглэгч засна, масштабыг заавал calibrate хийнэ |
| Backend | FastAPI + SQLite | `http://localhost:8000/docs` |
| Frontend | React (Vite) + SVG | `http://localhost:5173` |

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
cp .env.example .env              # Gemini key байвал .env дотор бичнэ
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
Нээх: http://localhost:5173. Дээд хэсэгт "Backend холбогдсон ✅" гарах ёстой.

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

## 6. Gemini (заавал биш)
https://aistudio.google.com → API key авч `backend/.env`-д `GEMINI_API_KEY=...` гэж бичнэ. Backend-ийг restart хийнэ.
Key байхгүй эсвэл алдаа гарвал систем автоматаар **template тайлбар** ашиглаж, үүнийгээ UI дээр шошгоор харуулна.
`.env` файлыг **хэзээ ч commit хийхгүй** (`.gitignore`-д орсон).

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
- Газрын **дээд тал = гудамж** гэж үзнэ.
- Объектууд нь тэгш өнцөгт хэлбэртэй бөгөөд 0° эсвэл 90° эргэлттэй байна.
- Хотын төлөвлөлтийн бодит норм (галын зай гэх мэт) хэрэгжүүлээгүй. Хэрэглэгч зайн дүрмээ өөрөө оруулна.
- ML model ~250 layout, 5 хүний үнэлгээн дээр сурсан тул жижиг, субъектив dataset юм. Үр дүнг `backend/models/model_report.json`-оос харна уу.
