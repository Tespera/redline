// 宣传截图用的示例设计稿：虚构的菜谱网站 Pantry。文案按浏览器语言显示中文或英文，
// capture.py 用两种语言各跑一遍，截出中英两套 README 配图。
const zh = /^zh\b/i.test(navigator.language);

const copy = zh
  ? {
      nav: ['菜谱', '食材', '专题', '关于'], login: '登录',
      crumb: '早餐 · 甜口', pick: '编辑精选',
      title: '柠檬乳酪松饼', lede: '蓬松、湿润，带一点柠檬香。周末早上二十五分钟就能端上桌。',
      stats: [['准备', '10 分钟'], ['烹饪', '15 分钟'], ['份量', '4 人份']],
      start: '开始做', save: '收藏',
      ingTitle: '食材', ingNote: '4 人份',
      ings: [['中筋面粉', '180 克'], ['乳清干酪', '250 克'], ['鸡蛋', '3 个'], ['牛奶', '160 毫升'], ['柠檬皮屑', '1 个的量'], ['细砂糖', '2 汤匙']],
      rating: '4.8 · 312 条评价',
    }
  : {
      nav: ['Recipes', 'Ingredients', 'Collections', 'About'], login: 'Sign in',
      crumb: 'Breakfast · Sweet', pick: "Editor's pick",
      title: 'Lemon ricotta pancakes', lede: 'Fluffy, tender and bright with lemon. On the table in 25 minutes on a slow weekend morning.',
      stats: [['Prep', '10 min'], ['Cook', '15 min'], ['Serves', '4']],
      start: 'Start cooking', save: 'Save',
      ingTitle: 'Ingredients', ingNote: 'For 4',
      ings: [['All-purpose flour', '180 g'], ['Ricotta', '250 g'], ['Eggs', '3'], ['Milk', '160 ml'], ['Lemon zest', '1 lemon'], ['Caster sugar', '2 tbsp']],
      rating: '4.8 · 312 reviews',
    };
document.documentElement.lang = zh ? 'zh-CN' : 'en';
document.title = `${copy.title} — Pantry`;

function Nav() {
  return (
    <nav>
      <div className="brand"><i />Pantry</div>
      {copy.nav.map((x) => <a key={x} href="#">{x}</a>)}
      <span className="spacer" />
      <a className="login" href="#">{copy.login}</a>
    </nav>
  );
}

function Button({ kind, children }) {
  return <button className={`btn ${kind}`}>{children}</button>;
}

function RecipeHeader() {
  return (
    <div className="head">
      <div className="crumb">{copy.crumb}<span className="badge">{copy.pick}</span></div>
      <h1 className="headline">{copy.title}</h1>
      <p className="lede">{copy.lede}</p>
      <div className="stats">
        {copy.stats.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}
      </div>
      <div className="actions">
        <Button kind="start">{copy.start}</Button>
        <Button kind="save">{copy.save}</Button>
        <span className="rating">★ {copy.rating}</span>
      </div>
    </div>
  );
}

function Ingredients() {
  return (
    <aside className="ings">
      <div className="ings-head"><h3>{copy.ingTitle}</h3><small>{copy.ingNote}</small></div>
      <ul>{copy.ings.map(([n, q]) => <li key={n}><span>{n}</span><em>{q}</em></li>)}</ul>
    </aside>
  );
}

export function RecipePage() {
  return (
    <>
      <Nav />
      <main className="recipe">
        <div className="photo" aria-hidden="true"><i className="plate" /><i className="stack" /><i className="lemon" /></div>
        <section className="body">
          <RecipeHeader />
          <Ingredients />
        </section>
      </main>
    </>
  );
}
