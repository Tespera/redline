import { FakeButton } from 'fake-ui';
import { Button } from './Button.jsx';

function Footer() {
  return (
    <div className="footer">
      <Button>取消</Button>
      <Button kind="primary">保存</Button>
    </div>
  );
}

export function App() {
  return (
    <main style={{ padding: 40, fontFamily: 'sans-serif' }}>
      <h1 className="page-title">项目详情</h1>
      <p className="desc">React 19 测试页</p>
      <Footer />
      <div className="lib-row">
        <FakeButton type="primary">提交审批</FakeButton>
      </div>
    </main>
  );
}
