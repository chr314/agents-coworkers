import { OFFICE_ACTIONS, type OfficeAction, type OfficeView } from '@agents-coworkers/protocol';
import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { api, explain } from '../api';
import { useKey } from '../keys';
import { Button, toast } from '../ui';
import { chatLog } from './chat';
import type { Stage } from './stage';

const LABELS: Record<OfficeAction, string> = {
  tomato: 'Throw a tomato',
  paper: 'Throw paper',
  coffee: 'Bring a coffee',
  cat: 'Send the cat',
};

interface Target {
  agentId: string;
  personId: number;
  name: string;
  x: number;
  y: number;
}

export function Menu({ office, stage }: { office: OfficeView; stage: Stage }) {
  const target = useSignal<Target | null>(null);

  useEffect(() => {
    const canvas = stage.app.canvas as HTMLCanvasElement;
    const click = (e: MouseEvent) => {
      const found = stage.personAt(e.clientX, e.clientY);
      target.value = found ? { ...found, x: e.clientX, y: e.clientY } : null;
    };
    const hover = (e: MouseEvent) => canvas.classList.toggle('over', stage.personAt(e.clientX, e.clientY) !== null);
    canvas.addEventListener('click', click);
    canvas.addEventListener('mousemove', hover);
    return () => {
      canvas.removeEventListener('click', click);
      canvas.removeEventListener('mousemove', hover);
    };
  }, []);
  useKey('escape', () => (target.value = null), target.value !== null);

  const t = target.value;
  if (!t) return null;
  const act = async (action: OfficeAction) => {
    target.value = null;
    try {
      chatLog.take([await api.send(office.slug, { action, targetId: t.personId, agentId: t.agentId })], true);
    } catch (e) {
      toast(`Not done: ${explain(e)}`, 4500);
    }
  };
  const left = Math.max(8, Math.min(t.x + 12, window.innerWidth - 200));
  const top = Math.max(8, Math.min(t.y - 80, window.innerHeight - 190));
  return (
    <div class="who" style={{ left: `${left}px`, top: `${top}px` }}>
      <strong>{t.name}</strong>
      {OFFICE_ACTIONS.map((a) => (
        <Button key={a} onClick={() => void act(a)}>
          {LABELS[a]}
        </Button>
      ))}
    </div>
  );
}
