# SmartPlot AI – Diagrams

GitHub дээр Mermaid диаграм автоматаар зураг болж харагдана.

## 1. System architecture
```mermaid
flowchart LR
  U[Хэрэглэгч / Browser] --> FE[React + Vite<br/>SVG visualization]
  FE -- JSON / HTTP --> API[FastAPI]
  subgraph Backend
    API --> PU[plot_utils<br/>Shapely polygon]
    API --> IU[image_utils<br/>OpenCV + calibration]
    API --> GEN[layout_generator<br/>GEOMETRY / rule-based]
    GEN --> MET[metrics<br/>area, utilization, violations]
    MET --> ML[ml/predictor<br/>RandomForest]
    MET --> EX[explainer]
    EX -. API key байвал .-> GEM[(Claude / Gemini API)]
    API --> DB[(SQLite)]
  end
  TR[ml/train_model] --> MODEL[(layout_rf.joblib)]
  RATE[(Хүний үнэлгээ<br/>ratings_rater*.csv)] --> TR
  MODEL --> ML
```

## 2. Use case
```mermaid
flowchart LR
  user((Хэрэглэгч<br/>газар эзэмшигч / архитектор))
  team((Баг / ML engineer))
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
  B -- Sample --> P[Polygon, метр]
  B -- Өргөн × урт --> P
  B -- Зураг --> C[Цэг дарах эсвэл OpenCV санал]
  C --> D[2 цэгээр масштаб calibrate]
  D --> P
  P --> E[Объект + зайн дүрэм сонгох]
  E --> F[3 стратегиар layout үүсгэх]
  F --> G[Шалгах: хил дотор, давхцалгүй, зай]
  G --> H[Metric тооцох + rule_score]
  H --> I{ML model байна уу?}
  I -- Тийм --> J[ML оноогоор эрэмбэлэх]
  I -- Үгүй --> K[rule_score-оор эрэмбэлэх]
  J --> L{Claude / Gemini?}
  K --> L
  L -- Амжилттай --> M[AI тайлбар]
  L -- Үгүй/алдаа --> N[Template тайлбар]
  M --> O[SVG + хүснэгт + тайлбар харуулах]
  N --> O
```
