// First page a new visitor sees: what eHashaa is for, what it does and how to start.
import { lazy, Suspense } from 'react'
import { DEMO_BOUNDARY, DEMO_GATES, DEMO_OBJECTS, DEMO_ZONES } from '../demo'

const PlotScene = lazy(() => import('./PlotScene'))
const NO_NEIGHBORS = []

const FEATURES = [
  {
    icon: '⌖', title: 'Газрын хилээ оруулна',
    text: 'Хиймэл дагуулын зураг дээр хашааныхаа буланг товшиж зурна, кадастрын зургаас солбицлыг автоматаар уншуулна, эсвэл гараар оруулна.',
  },
  {
    icon: '§', title: 'Нормд нийцүүлэн байрлуулна',
    text: 'Гудамжнаас 5 м, хөршөөс 3 м, сууц–гараж 6 м, жорлон–худаг 25 м, барилгажилт 40%-иас ихгүй гэх мэт R1–R15 заалтыг автоматаар шалгана.',
  },
  {
    icon: '◇', title: 'Гурван шилдэг хувилбар',
    text: 'Генетик алгоритм 500 орчим хувилбар туршиж, хүний үнэлгээгээр сурсан ML загвар оноо өгөөд хамгийн сайн гурвыг санал болгоно.',
  },
  {
    icon: '▲', title: '3D болон хэмжээстэй зураг',
    text: 'Хашаагаа эргүүлж харна. Өргөн, урт, нормын зай, барилга барих хязгаар харагдана. Барилга дээр хулганаа аваачихад бодит талбай нь м²-ээр гарна.',
  },
  {
    icon: '≈', title: 'Газрын нөхцөлийг тооцно',
    text: 'Copernicus өндрийн мэдээллээс налууг, OpenStreetMap-аас ойрын зам, хөршийн барилгыг олж, орцын талыг автоматаар санал болгоно.',
  },
  {
    icon: '✦', title: 'Дэд бүтэц ба тайлбар',
    text: 'Ус, бохир, цахилгаан, дулааны шийдэл, усалгааны хэрэгцээг тооцож, хувилбар бүрийг норм дүрэмд тулгуурлан энгийн хэлээр тайлбарлана.',
  },
]

const STEPS = [
  ['Хашаагаа олно', 'Газрын зургаас байршлаа олж, хашааны булангуудыг тэмдэглэнэ. Интернэтгүй бол жишээ газар ашиглаж болно.'],
  ['Юу барихаа сонгоно', 'Байшин, гэр, гараж, машины тоо, худаг, жорлон, хүлэмж, ногооны талбай зэрэг хэрэгтэй зүйлсээ хэмжээтэй нь сонгоно.'],
  ['Төлөвлөлт гаргана', 'Систем 1–3 секундэд нормын шаардлага хангасан гурван хувилбар гаргаж, багтахгүй зүйлсийн шийдлийг санал болгоно.'],
  ['Харьцуулж шалгана', 'Хувилбаруудыг 3D, дээрээс харсан зураг, нормын шалгалт, тайлбараар нь харьцуулаад тохирохыг нь сонгоно.'],
]

const LEGEND = [
  ['setback', 'Улаан тасархай шугам', 'Барилга барих хязгаар. Байшин, гэр энэ шугамын дотор байна: хашаанаас 3 м, гудамжнаас 3–5 м.'],
  ['well', 'Цэнхэр тойрог', 'Худгийн 25 м хамгаалалтын бүс. Жорлон, бохир энэ тойргоос гадна байна.'],
  ['toilet', 'Шар тойрог', 'Жорлонгоос сууц, гэр хүртэлх 8 м-ийн зай.'],
  ['pill', 'Хэмжээсийн шошго', 'Ногоон хүрээтэй бол норм хангасан, улаан бол зөрчилтэй. Хаалтанд нормын доод хэмжээ бий.'],
]

const AUDIENCE = [
  ['Айл өрх, газар эзэмшигч', 'Хашаандаа байшин, гараж, жорлон, худгаа хаана барихаа шийдэх, зөвшөөрөл авахын өмнө урьдчилсан төлөвлөгөөтэй болох.'],
  ['Архитектор, инженер', 'Захиалагчтай уулзахдаа нормд нийцсэн эскизийг хурдан гаргаж, хэд хэдэн хувилбарыг харьцуулах.'],
  ['Оюутан, судлаач', 'Гэр хорооллын норм дүрэм, хашааны зохион байгуулалтыг ойлгох, норм дүрмээс хайлт хийх.'],
]

export default function Landing({ onStart, onRules }) {
  return <main className="landing">
    <section className="landing-hero">
      <div className="landing-copy">
        <p className="eyebrow">Гэр хорооллын хашааны ухаалаг төлөвлөлт</p>
        <h1>Хашаагаа нормын дагуу хэдхэн минутад төлөвлө</h1>
        <p className="lead">
          eHashaa бол газрынхаа хилийг оруулахад байшин, гараж, худаг, жорлон, ногооны талбайг
          Монгол Улсын барилгын норм, стандартад нийцүүлэн байрлуулж, гурван хувилбарыг 3D болон
          хэмжээстэй зургаар гаргадаг вэб систем юм.
        </p>
        <div className="landing-actions">
          <button type="button" className="primary big-cta" onClick={onStart}>Төлөвлөлт эхлүүлэх →</button>
          <button type="button" className="ghost" onClick={onRules}>Норм дүрэм харах</button>
        </div>
        <dl className="landing-stats">
          <div><dt>Норм шалгалт</dt><dd>R1–R15</dd></div>
          <div><dt>Санал болгох хувилбар</dt><dd>3</dd></div>
          <div><dt>Тооцох хугацаа</dt><dd>1–3 сек</dd></div>
        </dl>
      </div>
      <div className="landing-visual" aria-label="Жишээ хашааны 3D загвар">
        <Suspense fallback={<div className="scene-loading">3D загвар ачаалж байна…</div>}>
          <PlotScene boundary={DEMO_BOUNDARY} objects={DEMO_OBJECTS} streetSide="bottom" gates={DEMO_GATES}
            gate={null} showStreet terrain={null} redLine={null} zones={DEMO_ZONES} neighbors={NO_NEIGHBORS} />
        </Suspense>
      </div>
    </section>

    <section className="landing-section landing-why">
      <div>
        <p className="eyebrow dark">Яагаад хэрэгтэй вэ ?</p>
        <h2>Хашааны төлөвлөлтийн алдаа хожим их зардал болдог</h2>
      </div>
      <p>
        Гэр хороололд байшинг хашаанд хэт ойр барих, жорлонг худаг, хөршийн хашаанд ойр байрлуулах нь
        эрүүл ахуй, галын аюулгүй байдал, барилгын зөвшөөрөлд асуудал үүсгэдэг. Норм дүрэм олон баримт
        бичигт тархсан, ойлгоход хэцүү. eHashaa эдгээр шаардлагыг нэг дор тооцож, таны газарт
        тохирсон, ойлгомжтой зургийг шууд гаргаж өгнө.
      </p>
    </section>

    <section className="landing-section">
      <p className="eyebrow dark">Юу хийдэг вэ ?</p>
      <h2>Системийн үндсэн боломжууд</h2>
      <div className="feature-grid">
        {FEATURES.map(({ icon, title, text }) => <article key={title} className="feature-card">
          <span className="feature-icon" aria-hidden="true">{icon}</span>
          <h3>{title}</h3>
          <p>{text}</p>
        </article>)}
      </div>
    </section>

    <section className="landing-section">
      <p className="eyebrow dark">Хэрхэн ажилладаг вэ ?</p>
      <h2>Дөрвөн алхам</h2>
      <ol className="steps">
        {STEPS.map(([title, text], i) => <li key={title}>
          <span className="step-number">{i + 1}</span>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>)}
      </ol>
    </section>

    <section className="landing-section landing-legend">
      <div>
        <p className="eyebrow">3D зургийг унших</p>
        <h2>Тэмдэглэгээ юуг илэрхийлдэг вэ ?</h2>
        <p className="legend-note">Дээрх жишээ загвар дээр хулганаа барилга дээр аваачвал түүний хэмжээ, бодит талбай гарна.</p>
      </div>
      <ul>
        {LEGEND.map(([kind, title, text]) => <li key={kind}>
          <i className={`legend-mark ${kind}`} aria-hidden="true" />
          <div><strong>{title}</strong><p>{text}</p></div>
        </li>)}
      </ul>
    </section>

    <section className="landing-section">
      <p className="eyebrow dark">Хэнд зориулсан бэ ?</p>
      <h2>Хашаа төлөвлөж буй хэн бүхэнд</h2>
      <div className="audience-grid">
        {AUDIENCE.map(([title, text]) => <article key={title}><h3>{title}</h3><p>{text}</p></article>)}
      </div>
      <p className="sources">
        Эх сурвалж: <a href="https://uds.ub.gov.mn/standard-one?id=7" target="_blank" rel="noreferrer">UCS 1105B:2023</a>,{' '}
        <a href="https://baigal.gs.gov.mn/wp-content/uploads/2023/06/MNS-5924-FULL.pdf#page=10" target="_blank" rel="noreferrer">MNS 5924:2015</a>,{' '}
        <a href="https://legalinfo.mn/mn/detail?lawId=210018" target="_blank" rel="noreferrer">БНбД 11-07-19</a>,{' '}
        Усны тухай хууль.
      </p>
    </section>

    <section className="landing-cta">
      <div>
        <h2>Өөрийн хашаагаа төлөвлөж эхлэх үү ?</h2>
        <p>
          Бүртгэл шаардлагагүй. Гаргасан төлөвлөлт нь урьдчилсан санал тул барилгын зөвшөөрөл
          авахын өмнө мэргэжлийн байгууллагаар нягтлуулна уу.
        </p>
      </div>
      <button type="button" className="primary big-cta" onClick={onStart}>Төлөвлөлт эхлүүлэх →</button>
    </section>
  </main>
}
