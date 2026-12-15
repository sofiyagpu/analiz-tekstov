import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { avatarColor, initials } from '../utils.js';
import Icon from './Icon.jsx';

export function Avatar({ name, size = 32 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: avatarColor(name), fontSize: size * 0.4 }}>
      {initials(name)}
    </span>
  );
}

export function useClickOutside(onOutside) {
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && onOutside();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onOutside]);
  return ref;
}

export default function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  return (
    <div className="user-menu" ref={ref}>
      <button className="avatar-btn" onClick={() => setOpen(!open)} title={user.name}>
        <Avatar name={user.name} size={34} />
      </button>
      {open && (
        <div className="menu menu-right">
          <div className="menu-profile">
            <Avatar name={user.name} size={44} />
            <div>
              <strong>{user.name}</strong>
              <span>
                @{user.username} · {user.role === 'teacher' ? 'учитель' : 'ученик'}
              </span>
            </div>
          </div>
          <button className="menu-item" onClick={logout}>
            <Icon name="logout" size={18} /> Выйти
          </button>
        </div>
      )}
    </div>
  );
}
