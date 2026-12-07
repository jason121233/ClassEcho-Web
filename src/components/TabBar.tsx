import { Icon } from './Icon';

const tabs = [
  { key: 'home', label: '首页', icon: 'home', path: '/' },
  { key: 'assistant', label: '助手', icon: 'chat', path: '/assistant' },
  { key: 'settings', label: '设置', icon: 'settings', path: '/settings' },
] as const;

export function TabBar({ current }: { current: string }) {
  return (
    <nav className="tabbar" aria-label="主导航">
      <div className="tabbar__inner">
        {tabs.map((tab) => (
          <a
            key={tab.key}
            className={`tabbar__item ${current === tab.key ? 'is-active' : ''}`}
            href={`#${tab.path}`}
            aria-current={current === tab.key ? 'page' : undefined}
          >
            <span className="tabbar__icon">
              <Icon name={tab.icon} size={22} filled={current === tab.key && tab.key === 'home'} />
            </span>
            <span className="tabbar__label">{tab.label}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}
