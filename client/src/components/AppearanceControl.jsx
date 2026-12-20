import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { ThemeOptions } from './ThemeOptions.jsx';

const icons = { light: Sun, dark: Moon, system: Monitor };
const labels = { light: 'Light appearance', dark: 'Dark appearance', system: 'System appearance' };

export function AppearanceControl() {
  const { preference, setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const Icon = icons[preference];

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.type === 'pointerdown' && !containerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [open]);

  return <div className="appearance-control" ref={containerRef}>
    <button className="appearance-trigger" type="button" ref={triggerRef} aria-label={`Appearance: ${labels[preference]}`} aria-expanded={open} aria-controls="appearance-menu" onClick={() => setOpen((value) => !value)}><Icon size={17} /><span className="sr-only">Appearance</span></button>
    {open && <div className="appearance-menu" id="appearance-menu" role="group" aria-label="Quick appearance selection"><ThemeOptions compact preference={preference} onChange={(value) => { setPreference(value); setOpen(false); triggerRef.current?.focus(); }} /></div>}
  </div>;
}
