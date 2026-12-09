const path = require('node:path');
const root = path.resolve(__dirname, '../../frontend/node_modules');
const React = require(path.join(root, 'react'));
const { renderToStaticMarkup } = require(path.join(root, 'react-dom/server'));
const icons = require(path.join(root, 'lucide-react'));

const names = ['Home', 'UserRound', 'Briefcase', 'Search', 'Bell', 'MessageCircle', 'Wallet', 'Settings',
  'ShieldCheck', 'Plus', 'ChevronRight', 'MapPin', 'Star', 'Clock', 'CheckCircle', 'Eye',
  'CalendarDays', 'Smartphone', 'Mail', 'LockKeyhole', 'CreditCard', 'Receipt', 'Wrench', 'LogOut'];
console.log(JSON.stringify(Object.fromEntries(names.map(name => [name,
  renderToStaticMarkup(React.createElement(icons[name], { color: '#0E4B35', size: 28 }))]))));
