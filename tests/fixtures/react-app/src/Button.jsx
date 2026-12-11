// 模拟组件库里的按钮：内部再包一层，用来验证定位会越过库组件、停在业务代码里。
function Inner({ children, ...rest }) {
  return <span className="btn-inner" {...rest}>{children}</span>;
}

export function Button({ children, kind = 'default' }) {
  return (
    <button className={`btn btn-${kind}`}>
      <Inner>{children}</Inner>
    </button>
  );
}
