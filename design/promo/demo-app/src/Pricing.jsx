const plans = [
  { name: 'Starter', price: '$0', per: '/ month', sub: 'For side projects and trying things out.', cta: 'Get started', perks: ['3 dashboards', '7-day history', 'Community support'] },
  { name: 'Pro', price: '$24', per: '/ month', sub: 'For teams shipping every week.', cta: 'Start 14-day trial', perks: ['Unlimited dashboards', '1-year history', 'Slack alerts'], featured: true },
  { name: 'Enterprise', price: 'Custom', sub: 'SSO, audit logs and a named contact.', cta: 'Talk to sales', perks: ['Everything in Pro', 'SAML SSO', '99.9% uptime SLA'] },
];

function Nav() {
  return (
    <nav>
      <div className="brand"><i />Lumen</div>
      <a href="#">Product</a><a href="#">Customers</a><a href="#">Pricing</a><a href="#">Docs</a>
      <span className="spacer" />
      <a className="login" href="#">Sign in</a>
    </nav>
  );
}

function PlanCard({ plan }) {
  return (
    <article className={plan.featured ? 'plan pro' : 'plan'}>
      <h3>{plan.name}</h3>
      {plan.featured && <span className="badge">Most popular</span>}
      <div className="price">{plan.price} {plan.per && <small>{plan.per}</small>}</div>
      <p className="sub">{plan.sub}</p>
      <button className="cta">{plan.cta}</button>
      <ul>{plan.perks.map((p) => <li key={p}>{p}</li>)}</ul>
    </article>
  );
}

export function Pricing() {
  return (
    <>
      <Nav />
      <header>
        <span className="eyebrow">Pricing</span>
        <h1 className="headline">Analytics your whole team will actually read</h1>
        <p className="lede">Start free. Upgrade when your dashboards outgrow you.</p>
        <div className="toggle"><span className="on">Monthly</span><span>Yearly · save 20%</span></div>
      </header>
      <section className="plans">
        {plans.map((p) => <PlanCard key={p.name} plan={p} />)}
      </section>
    </>
  );
}
