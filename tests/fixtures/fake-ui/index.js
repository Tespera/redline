// 模拟装在 node_modules 里的组件库（如 antd）：内部有多层元素。
import { createElement as h } from 'react';

function Wave({ children }) {
  return h('span', { className: 'fake-wave' }, children);
}

export function FakeButton({ children, type = 'default' }) {
  return h('button', { className: `fake-btn fake-btn-${type}` }, h(Wave, null, h('span', { className: 'fake-label' }, children)));
}
