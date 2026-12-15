import Icon from './Icon.jsx';
import { fileKind } from '../utils.js';

const LOOK = {
  doc: { icon: 'doc', color: '#2b7de9' },
  pdf: { icon: 'doc', color: '#e5483b' },
  image: { icon: 'image', color: '#d97706' },
  file: { icon: 'doc', color: '#6c717e' },
};

export default function FileIcon({ doc, size = 22 }) {
  const look = LOOK[fileKind(doc)];
  return <Icon name={look.icon} size={size} style={{ color: look.color, flex: 'none' }} />;
}
