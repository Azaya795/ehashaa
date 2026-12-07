# SmartPlot AI – Diagrams

GitHub дээр Mermaid диаграм автоматаар зураг болж харагдана.

## 1. System architecture
```mermaid
flowchart LR
  U[Хэрэглэгч / Browser] --> FE[React + Vite<br/>Leaflet, 3D, SVG]
  FE -- JSON / HTTP --> API[FastAPI]
  subgraph Backend
    API --> PU[plot_utils<br/>Shapely polygon]
    API --> IU[image_utils<br/>OpenCV + calibration]
    API --> CAD[cadastral<br/>UTM, налуу, зам, хөрш]
    CAD -.-> OSM[(OpenStreetMap<br/>Overpass)]
    API --> GEN[optimizer<br/>DEAP генетик алгоритм]
    GEN --> HARD[layout_generator<br/>хатуу дүрэм, Shapely]
    GEN --> MET[evaluation<br/>metrics + норм]
    MET --> ML[ml/predictor<br/>XGBoost / RandomForest]
    ML -- 1-5 оноо --> GEN
    MET --> EX[explainer]
    EX -. API key байвал .-> GEM[(Gemini 2.5 Flash / Claude)]
    API --> DB[(Supabase / SQLite)]
  end
  TR[ml/train_model] --> MODEL[(layout_model.joblib)]
  RATE[(Хүний үнэлгээ<br/>ratings_rater*.csv)] --> TR
  MODEL --> ML
```

## 2. Use case
```mermaid
flowchart LR
  user((Хэрэглэгч<br/>газар эзэмшигч / архитектор))
  team((Баг / ML engineer))
  user --> UC0[Хиймэл дагуулын зураг дээр хашаа зурах]
  user --> UC1[Жишээ газар сонгох]
  user --> UC2[Газрын хэмжээ оруулах]
  user --> UC3[Кадастрын зураг upload хийх]
  UC3 --> UC4[Хил зурах / засах]
  UC3 --> UC5[Масштаб calibrate хийх]
  user --> UC6[Объект ба хэмжээ сонгох]
  user --> UC7[Layout хувилбар үүсгэх]
  user --> UC8[Хувилбаруудыг харьцуулах]
  user --> UC9[Тайлбар унших]
  team --> UC10[Layout үнэлэх]
  team --> UC11[ML model сургах]
```

## 3. Workflow
```mermaid
flowchart TD
  A[Газар оруулах] --> B{Ямар аргаар?}
  B -- Газрын зураг --> Z[Булан товших → UTM метр<br/>+ OSM орц, хөрш] --> P
  B -- Sample --> P[Polygon, метр]
  B -- Өргөн × урт --> P
  B -- Зураг --> C[Цэг дарах эсвэл OpenCV санал]
  C --> D[2 цэгээр масштаб calibrate]
  D --> P
  P --> E[Объект + зайн дүрэм сонгох]
  E --> F[Generation 0: 50 хувилбар]
  F --> G{Хатуу дүрэм хангасан уу?}
  G -- Үгүй --> X[0 оноо, хасагдана]
  G -- Тийм --> I{ML model байна уу?}
  I -- Тийм --> J[ML оноо 1-5]
  I -- Үгүй --> K[rule_score]
  J --> S[Selection, crossover, mutation]
  K --> S
  S -- 10 үе хүртэл --> G
  S --> T[Ялгаатай Top-3]
  T --> L{Gemini / Claude?}
  L -- Амжилттай --> M[AI тайлбар]
  L -- Үгүй/алдаа --> N[Template тайлбар]
  M --> O[SVG + хүснэгт + тайлбар харуулах]
  N --> O
```
