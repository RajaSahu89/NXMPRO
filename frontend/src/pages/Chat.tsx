import { FormEvent, useEffect, useRef, useState } from 'react';
import { Send, Smile, Trash2, Users, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { api, errMsg, getToken, refreshSession } from '../services/api';
import { isHR } from '../types';
import { Avatar, Button, ConfirmModal, PageHeader, cn } from '../components/ui';
import { fmtDateTime } from '../utils/format';

const ROOM = 'general';
const EMOJIS = ['😀','😂','😊','😍','😎','🤔','😢','😡','👍','👎','👏','🙏','🎉','🔥','❤️','💯','✅','❌','⭐','🚀','📌','📎','☕','🎂','@','#','$','%','&','*','!','?','₹','€','£','→','✔','•','…','™'];

function listen(onEvent: (e: any) => void) {
  const stop = new AbortController();
  (async () => {
    while (!stop.signal.aborted) {
      try {
        const res = await fetch('/api/chat/stream', { headers: { Authorization: `Bearer ${getToken()}` }, signal: stop.signal });
        if (res.status === 401) await refreshSession();
        if (res.ok && res.body) {
          onEvent({ type: 'sync' });
          const reader = res.body.getReader(), text = new TextDecoder();
          let buf = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += text.decode(value, { stream: true });
            const parts = buf.split('\n\n'); buf = parts.pop()!;
            parts.filter((p) => p.startsWith('data: ')).forEach((p) => onEvent(JSON.parse(p.slice(6))));
          }
        }
      } catch { /* retry below */ }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  })();
  return () => stop.abort();
}

export default function Chat() {
  const { user } = useAuth();
  const { toast } = useToast();
  const hr = isHR(user!.role);
  const [people, setPeople] = useState<any[]>([]);
  const [room, setRoom] = useState(ROOM);
  const [messages, setMessages] = useState<any[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [clearing, setClearing] = useState(false);
  const [picker, setPicker] = useState(false);
  const roomRef = useRef(room);
  const end = useRef<HTMLDivElement>(null);
  roomRef.current = room;

  const fail = (e: any) => toast('error', errMsg(e));
  const loadPeople = () => api.get('/chat/people').then((r) => setPeople(r.data)).catch(fail);
  const load = (id: string) => api.get(`/chat/messages/${id}`).then((r) => { if (roomRef.current === id) setMessages(r.data); }).catch(fail);
  const roomOf = (m: any) => (!m.recipientId ? ROOM : m.senderId === user!.id ? m.recipientId : m.senderId);
  const add = (m: any) => {
    const id = roomOf(m);
    if (id === roomRef.current) setMessages((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
    else setFresh((x) => [...x, id]);
  };

  useEffect(() => listen((e) => {
    if (e.type === 'message') add(e.message);
    if (e.type === 'delete') setMessages((x) => x.filter((m) => m.id !== e.id));
    if (e.type === 'clear' && roomRef.current === ROOM) setMessages([]);
    if (e.type === 'people') loadPeople();
    if (e.type === 'sync') { loadPeople(); load(roomRef.current); }
  }), []);
  useEffect(() => { setMessages([]); setFresh((x) => x.filter((i) => i !== room)); load(room); }, [room]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages]);

  const byId = new Map(people.map((p) => [p.id, p]));
  const current = byId.get(room);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText('');
    try { add((await api.post(`/chat/messages/${room}`, { body })).data); } catch (err) { setText(body); fail(err); }
  };
  const item = (id: string, name: string, icon: JSX.Element, muted?: boolean) => (
    <button key={id} onClick={() => setRoom(id)} className={cn('w-full flex items-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold text-left', room === id ? 'bg-primary text-[#101820]' : 'hover:bg-primary/25')}>
      {icon}<span className="truncate flex-1">{name}</span>{muted && <VolumeX className="w-3.5 h-3.5" />}{fresh.includes(id) && <span className="w-2 h-2 rounded-full bg-accent" aria-label="New message" />}
    </button>
  );

  return (
    <>
      <PageHeader title="Chat" subtitle="Talk with your team in real time" />
      <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
        <div className="glass p-2 space-y-1 overflow-y-auto max-h-48 md:max-h-[65vh]">
          {item(ROOM, 'Everyone', <Users className="w-6 h-6" />)}
          {people.filter((p) => p.id !== user!.id).map((p) => item(p.id, p.name, <Avatar name={p.name} src={p.photoUrl} size={24} />, p.muted))}
        </div>
        <div className="glass flex flex-col h-[65vh] min-w-0">
          <div className="flex items-center justify-between gap-2 p-3 border-b border-[var(--line)]">
            <b className="truncate">{current?.name ?? 'Everyone'}</b>
            {hr && room === ROOM && <Button variant="ghost" onClick={() => setClearing(true)}><Trash2 className="w-4 h-4" />Clear chat</Button>}
            {hr && current && !isHR(current.role) && (
              <Button variant="ghost" onClick={() => api.put(`/chat/mute/${room}`, { muted: !current.muted }).then(loadPeople).catch(fail)}>
                {current.muted ? <><Volume2 className="w-4 h-4" />Unmute</> : <><VolumeX className="w-4 h-4" />Mute</>}
              </Button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {!messages.length && <p className="text-center text-sm text-muted py-8">No messages yet. Say hello.</p>}
            {messages.map((m) => {
              const mine = m.senderId === user!.id;
              return (
                <div key={m.id} className={cn('flex items-center gap-1', mine && 'flex-row-reverse')}>
                  <div className={cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm', mine ? 'bg-primary text-[#101820]' : 'glass-strong')}>
                    {!mine && <div className="text-xs font-semibold">{byId.get(m.senderId)?.name ?? 'Former member'}</div>}
                    <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    <div className="text-[10px] opacity-60 mt-0.5">{fmtDateTime(m.createdAt)}</div>
                  </div>
                  {(mine || (hr && room === ROOM)) && <button aria-label="Delete message" className="p-1 text-muted hover:text-accent" onClick={() => api.delete(`/chat/messages/${m.id}`).catch(fail)}><Trash2 className="w-3.5 h-3.5" /></button>}
                </div>
              );
            })}
            <div ref={end} />
          </div>
          {picker && (
            <div className="flex flex-wrap gap-1 p-2 border-t border-[var(--line)] max-h-32 overflow-y-auto" role="listbox" aria-label="Emoji and special characters">
              {EMOJIS.map((ch) => <button key={ch} type="button" className="w-9 h-9 rounded-xl text-lg hover:bg-primary/25" onClick={() => setText((t) => (t + ch).slice(0, 2000))}>{ch}</button>)}
            </div>
          )}
          <form onSubmit={send} className="flex gap-2 p-3 border-t border-[var(--line)]">
            <Button type="button" variant="ghost" aria-label="Emoji and special characters" aria-pressed={picker} onClick={() => setPicker((v) => !v)}><Smile className="w-4 h-4" /></Button>
            <input className="input" aria-label="Message" placeholder="Type a message" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" aria-label="Send" disabled={!text.trim()}><Send className="w-4 h-4" /></Button>
          </form>
        </div>
      </div>
      <ConfirmModal open={clearing} danger title="Clear the company chat?" message="This deletes every message in Everyone and cannot be undone." onClose={() => setClearing(false)}
        onConfirm={() => { setClearing(false); api.delete('/chat/room').catch(fail); }} />
    </>
  );
}
