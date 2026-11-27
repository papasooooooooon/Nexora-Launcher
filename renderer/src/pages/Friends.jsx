import { useEffect, useState, useCallback } from 'react';
import { useApp } from '../main.jsx';
import { api, LOADER_NAMES } from '../api.js';
import { Icon, Toggle, useAsync, usePoll, useToast } from '../ui.jsx';

// Дополнительно: свой сервер или чужой адрес (обычно не нужно — аккаунты работают сразу).
export function Setup({ st, reload, onBack }) {
  const [url, setUrl] = useState('');
  const [host, setHost] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api.social.hostStatus().then(setHost).catch(() => {}); }, []);
  const connect = async (u) => {
    setBusy(true); setErr('');
    try { await api.social.setUrl(u); await reload(); onBack && onBack(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const useLocal = async () => {
    setBusy(true); setErr('');
    try { await api.social.setUrl(''); await api.social.ensureLocal(); setHost(await api.social.hostStatus()); await reload(); onBack && onBack(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="grid g2">
      <section className="card col">
        <h3>Сервер друга или общий сервер</h3>
        <p className="dim small" style={{ lineHeight: 1.6 }}>Чтобы дружить с другими игроками, вы должны быть на одном сервере NEXORA. Вставьте адрес, который дал друг (или его адрес из этого окна).</p>
        <div className="field"><label>Адрес сервера</label><input className="input" placeholder="https://nexora.example.com или http://192.168.1.20:8787" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url && connect(url)} /></div>
        <button className="btn primary" disabled={!url || busy} onClick={() => connect(url)}>{busy ? <span className="spinner" /> : <Icon name="globe" />}Подключиться</button>
      </section>
      <section className="card col">
        <h3>Мой сервер на этом компьютере</h3>
        <p className="dim small" style={{ lineHeight: 1.6 }}>Ваш лаунчер уже хранит аккаунты у вас на компьютере. Друзья подключаются к вам по адресу ниже, пока ваш лаунчер открыт. Через интернет нужен VPN (Radmin, Tailscale, ZeroTier) или проброс порта.</p>
        {host && host.addresses.length > 0 && <div className="col" style={{ gap: 6 }}><span className="small dim">Адреса для друзей:</span>{host.addresses.map((a) => <div key={a} className="code">{a}</div>)}</div>}
        <label className="row small" style={{ gap: 8 }}><Toggle on={!!(host && host.addresses && host.addresses.length)} onChange={async (v) => { try { setHost(await api.social.setLan(v)); } catch (e) { setErr(e.message); } }} />Разрешить подключения из моей локальной сети (по умолчанию только этот компьютер)</label>
        <button className="btn" disabled={busy} onClick={useLocal}><Icon name="power" />Использовать свой сервер</button>
      </section>
      {err && <span className="badge bad" style={{ gridColumn: '1 / -1', justifySelf: 'start' }}>{err}</span>}
      {onBack && <button className="btn" style={{ justifySelf: 'start' }} onClick={onBack}>Назад</button>}
    </div>
  );
}


const isLoop = (u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(u || '');

// Вставить код приглашения от друга: лаунчер сам подключится к его серверу и отправит заявку.
function AcceptInvite({ reload, toast }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api.social.acceptInvite(code.trim());
      setCode('');
      setMsg(r.added ? `Заявка отправлена игроку ${r.friend}` : `Вы подключены к серверу игрока ${r.friend}. Зарегистрируйтесь или войдите: заявка отправится сама.`);
      await reload();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <section className="card col">
      <h3 style={{ margin: 0 }}>У меня есть код друга</h3>
      <p className="dim small" style={{ lineHeight: 1.6 }}>Друг присылает вам код вида <span className="mono">NX1-…</span>. Вставьте его сюда: лаунчер подключится к серверу друга, и вы окажетесь в одной сети.</p>
      <div className="row"><input className="input grow mono" placeholder="NX1-…" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code && go()} />
        <button className="btn primary" disabled={!code.trim() || busy} onClick={go}>{busy ? <span className="spinner" /> : <Icon name="check" />}Принять</button></div>
      {err && <div className="badge bad" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>{err}</div>}
      {msg && <div className="badge good" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>{msg}</div>}
    </section>
  );
}

// Мой код приглашения. Если аккаунты хранятся на этом компьютере, включаем доступ через интернет (Cloudflare), иначе код строится из адреса общего сервера.
function MyInvite({ st, toast }) {
  const own = isLoop(st.url);
  const [host, setHost] = useState(null);
  const [invite, setInvite] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const refreshHost = useCallback(async () => { try { setHost(await api.social.hostStatus()); } catch (_) { /* демо */ } }, []);
  useEffect(() => { refreshHost(); }, [refreshHost]);
  const tun = host && host.tunnel ? host.tunnel : { state: 'off', url: '', error: '' };
  const loadCode = useCallback(async () => {
    try { setInvite(await api.social.invite()); setErr(''); } catch (e) { setInvite(null); setErr(e.message); }
  }, []);
  useEffect(() => { loadCode(); }, [loadCode, tun.state, tun.url, st.url]);
  const toggle = async () => {
    setBusy(true); setErr('');
    try { setHost(await (tun.state === 'on' ? api.social.closeInternet() : api.social.openInternet())); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(invite.code); toast('Код скопирован. Отправьте его другу', 'ok'); } catch (_) { toast('Выделите код и скопируйте вручную (Ctrl+C)', 'err'); } };
  return (
    <section className="card col">
      <h3 style={{ margin: 0 }}>Пригласить друга</h3>
      {own && (
        <div className="row between wrap" style={{ gap: 12 }}>
          <div className="grow" style={{ minWidth: 240 }}>
            <b>Доступ через интернет</b>
            <div className="dim small" style={{ lineHeight: 1.5, marginTop: 2 }}>
              {tun.state === 'on' ? 'Включён: друзья из любой точки мира подключатся по коду. Лаунчер должен оставаться открытым.' : 'Ваши аккаунты хранятся на этом компьютере. Чтобы друг мог к вам подключиться из другого города, включите доступ: роутер и VPN не нужны (используется Cloudflare Tunnel).'}
            </div>
          </div>
          <button className={'btn ' + (tun.state === 'on' ? '' : 'primary')} disabled={busy || tun.state === 'downloading' || tun.state === 'starting'} onClick={toggle}>
            {(busy || tun.state === 'downloading' || tun.state === 'starting') ? <span className="spinner" /> : <Icon name="globe" />}
            {tun.state === 'downloading' ? 'Скачиваю компонент…' : tun.state === 'starting' ? 'Запускаю…' : tun.state === 'on' ? 'Выключить' : 'Включить'}
          </button>
        </div>
      )}
      {tun.error && <div className="badge bad" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>{tun.error}</div>}
      {invite ? (
        <div className="col" style={{ gap: 8 }}>
          <span className="small dim">Ваш код приглашения{invite.viaInternet ? '' : ' (работает только в вашей локальной сети)'}:</span>
          <div className="row"><input className="input grow mono" readOnly value={invite.code} onFocus={(e) => e.target.select()} /><button className="btn primary" onClick={copy}><Icon name="copy" />Копировать</button></div>
          <span className="small dim">Друг вставляет этот код в разделе «Друзья» → «У меня есть код друга», регистрируется, и вы автоматически получаете заявку в друзья.</span>
        </div>
      ) : (err && <span className="small dim" style={{ lineHeight: 1.5 }}>{err}</span>)}
    </section>
  );
}

const NICK_OK = /^[A-Za-z0-9_]{3,16}$/;

export function Auth({ st, reload, initial = 'login', onChangeServer }) {
  const [mode, setMode] = useState(initial);
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const reg = mode === 'register';
  const nickBad = u.length > 0 && !NICK_OK.test(u);
  const pwBad = reg && p.length > 0 && p.length < 8;
  const ok = NICK_OK.test(u) && (reg ? p.length >= 8 : p.length >= 1);
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true); setErr('');
    try { await (reg ? api.social.register(u, p) : api.social.login(u, p)); setP(''); await reload(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const hint = nickBad
    ? (/[^\x00-\x7F]/.test(u) ? 'Русские буквы нельзя: используйте латиницу, цифры и _' : 'Ник: от 3 до 16 символов, латиница, цифры и _')
    : 'Латиница, цифры и _, от 3 до 16 символов';
  return (
    <section className="card col" style={{ maxWidth: 460 }}>
      <div className="row between"><h3 style={{ margin: 0 }}>Аккаунт NEXORA</h3>
        <div className="tabs"><button className={!reg ? 'on' : ''} onClick={() => { setMode('login'); setErr(''); }}>Вход</button><button className={reg ? 'on' : ''} onClick={() => { setMode('register'); setErr(''); }}>Регистрация</button></div></div>
      <p className="dim small" style={{ lineHeight: 1.6 }}>{reg ? 'Придумайте ник и пароль. Это аккаунт лаунчера (не Microsoft): ник станет вашим ником в игре.' : 'Войдите, чтобы пользоваться друзьями.'}</p>
      <div className="field"><label>Ник</label>
        <input className="input" autoFocus value={u} maxLength={32} autoComplete="username" style={nickBad ? { borderColor: 'var(--bad)' } : undefined} onChange={(e) => setU(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        <span className={'small ' + (nickBad ? '' : 'dim')} style={nickBad ? { color: 'var(--bad)' } : undefined}>{hint}</span></div>
      <div className="field"><label>Пароль</label>
        <div className="row"><input className="input" type={show ? 'text' : 'password'} value={p} autoComplete={reg ? 'new-password' : 'current-password'} style={pwBad ? { borderColor: 'var(--bad)' } : undefined} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          <button type="button" className="btn" onClick={() => setShow(!show)}>{show ? 'Скрыть' : 'Показать'}</button></div>
        {reg && <span className="small" style={pwBad ? { color: 'var(--bad)' } : { color: 'var(--fg-dim)' }}>Минимум 8 символов{p ? ` (сейчас ${p.length})` : ''}</span>}</div>
      {st.pendingFriend && <div className="badge accent" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>После входа отправим заявку в друзья игроку {st.pendingFriend}</div>}
      {err && <div className="badge bad" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>{err}</div>}
      <button className="btn primary" disabled={!ok || busy} onClick={submit}>{busy ? <span className="spinner" /> : <Icon name="user" />}{reg ? 'Создать аккаунт' : 'Войти'}</button>
      <div className="row between small dim"><span>Аккаунты хранятся: <span className="mono">{st.url}</span></span>{onChangeServer && <button className="chip" onClick={onChangeServer}>Другой сервер</button>}</div>
      {!st.secure && st.url && !/127\.0\.0\.1|localhost/.test(st.url) && <span className="badge warn" style={{ alignSelf: 'flex-start' }}>Соединение без шифрования: используйте уникальный пароль</span>}
    </section>
  );
}

export default function Friends() {
  const { cfg, setCfg, profiles, refresh, select, play, game } = useApp();
  const run = useAsync();
  const toast = useToast();
  const [st, setSt] = useState(null);
  const [data, setData] = useState(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [selectedChat, setSelectedChat] = useState('');
  const [chatMessages, setChatMessages] = useState([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const share = cfg.social.share;

  const [autoErr, setAutoErr] = useState('');
  const [showSetup, setShowSetup] = useState(false);

  const reload = useCallback(async () => { setSt(await api.social.status()); setData(null); await refresh(); }, [refresh]);
  // Аккаунты работают сразу: если сервер не выбран, лаунчер сам подключается к встроенному (или к серверу из сборки)
  const connectAuto = useCallback(async () => {
    setAutoErr('');
    try {
      const s0 = await api.social.status();
      if (!s0.url) { if (s0.defaultUrl) await api.social.setUrl(s0.defaultUrl); else await api.social.ensureLocal(); }
    } catch (e) { setAutoErr(e.message); }
    await reload();
  }, [reload]);
  useEffect(() => { connectAuto(); }, [connectAuto]);
  usePoll(async () => {
    if (!st || !st.loggedIn) return;
    try { setData(await api.social.friends()); setErr(''); } catch (e) { setErr(e.message); }
  }, 8000, [st && st.loggedIn]);

  const act = async (a, n) => { const r = await run(() => api.social.action(a, n)); if (r) { setData(r); if (a === 'add') setName(''); if (a === 'remove' && selectedChat === n) setSelectedChat(''); } };
  usePoll(async () => { if (!selectedChat || !st || !st.loggedIn) return; try { const r = await api.social.getChat(selectedChat); setChatMessages(r.messages || []); } catch (e) { setErr(e.message); } }, 2500, [selectedChat, st && st.loggedIn]);
  const sendMessage = async () => { const message = chatDraft.trim(); if (!message || !selectedChat || chatBusy) return; setChatBusy(true); try { await api.social.sendChat(selectedChat, message); setChatDraft(''); const r = await api.social.getChat(selectedChat); setChatMessages(r.messages || []); } catch (e) { setErr(e.message); } finally { setChatBusy(false); } };

  const join = async (f) => {
    if (game.running || game.busy) return toast('Сначала закройте запущенную игру', 'err');
    const pl = f.playing;
    let prof = profiles.find((p) => p.mc === pl.mc && p.loader === pl.loader) || profiles.find((p) => p.mc === pl.mc);
    if (!prof) {
      prof = await run(() => api.profiles.create({ name: `С другом ${f.username}`, mc: pl.mc || '1.21.4', loader: pl.loader || 'vanilla' }), 'Создана сборка под версию друга');
      if (!prof) return;
      await refresh();
    }
    await select(prof.id);
    await play({ profile: prof, join: { host: pl.server.host, port: pl.server.port } });
  };

  if (!st) return <div className="page"><div className="skeleton" style={{ height: 200 }} /></div>;
  return (
    <div className="page">
      <div className="row between wrap">
        <div className="page-title"><h1>Друзья</h1>{st.loggedIn && <p>Вы вошли как {st.username}</p>}</div>
        {st.loggedIn && <button className="btn" onClick={async () => { await run(() => api.social.logout()); reload(); }}>Выйти</button>}
      </div>

      {!st.loggedIn && showSetup && <Setup st={st} reload={reload} onBack={() => setShowSetup(false)} />}
      {!st.loggedIn && !showSetup && st.url && <div className="grid g2" style={{ alignItems: 'start' }}><Auth st={st} reload={reload} initial="register" onChangeServer={() => setShowSetup(true)} /><AcceptInvite reload={reload} toast={toast} /></div>}
      {!st.loggedIn && !showSetup && !st.url && (
        <section className="card col" style={{ maxWidth: 460 }}>
          {autoErr
            ? <><div className="badge bad" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>{autoErr}</div>
                <div className="row"><button className="btn primary" onClick={connectAuto}><Icon name="refresh" />Повторить</button><button className="btn" onClick={() => setShowSetup(true)}>Указать сервер вручную</button></div></>
            : <div className="row"><span className="spinner" />Готовлю аккаунты…</div>}
        </section>
      )}

      {st.loggedIn && (
        <>
          <div className="row">
            <div className="search grow"><Icon name="search" size={16} /><input className="input" placeholder="Ник друга…" value={name} maxLength={16} onChange={(e) => setName(e.target.value.replace(/[^\w]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && name && act('add', name)} /></div>
            <button className="btn primary" disabled={!name} onClick={() => act('add', name)}><Icon name="plus" />Добавить</button>
          </div>
          <span className="small dim" style={{ lineHeight: 1.5 }}>Добавлять по нику можно только игроков, зарегистрированных на том же сервере, что и вы. Если друг на другом компьютере, отправьте ему код приглашения ниже.</span>
          {err && <span className="badge bad" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>{err}</span>}

          {data && data.incoming.length > 0 && (
            <section className="card"><h3>Заявки в друзья</h3>
              <div className="col">{data.incoming.map((n) => (
                <div key={n} className="row between"><b>{n}</b><div className="row"><button className="btn sm primary" onClick={() => act('accept', n)}><Icon name="check" size={14} />Принять</button><button className="btn sm danger" onClick={() => act('decline', n)}>Отклонить</button></div></div>
              ))}</div></section>
          )}

          <section className="card"><h3>Друзья {data ? `· ${data.friends.length}` : ''}</h3>
            {!data && <div className="skeleton" style={{ height: 70 }} />}
            {data && !data.friends.length && <div className="empty small">Пока никого нет. Добавьте друга по нику: он увидит заявку в своём лаунчере.</div>}
            <div className="col">
              {(data ? data.friends : []).map((f) => (
                <div key={f.username} className="row item" style={{ padding: '8px 4px' }}>
                  <div style={{ position: 'relative' }}>
                    <div className="user-chip" style={{ padding: 0, background: 'none' }}><div className="av">{f.username[0].toUpperCase()}</div></div>
                    <i style={{ position: 'absolute', right: -2, bottom: -2, width: 11, height: 11, borderRadius: '50%', border: '2px solid var(--bg-2)', background: f.online ? 'var(--good)' : 'var(--fg-dim)' }} />
                  </div>
                  <div className="grow">
                    <b>{f.username}</b>
                    <div className="dim small">{f.playing ? `Играет · ${f.playing.server.name || f.playing.server.host} · ${f.playing.mc || '?'} ${f.playing.loader ? LOADER_NAMES[f.playing.loader] || '' : ''}` : f.online ? 'В сети' : 'Не в сети'}</div>
                  </div>
                  <button className="btn sm" onClick={() => { setSelectedChat(f.username); setErr(''); }}><Icon name="message-circle" size={14} />Чат</button>
                  {f.playing && <button className="btn primary sm" disabled={game.running || game.busy} onClick={() => join(f)}><Icon name="play" size={14} />Присоединиться</button>}
                  <button className="btn sm icon danger" title="Удалить из друзей" onClick={() => act('remove', f.username)}><Icon name="trash" size={14} /></button>
                </div>
              ))}
            </div>
            {data && data.outgoing.length > 0 && <div className="row wrap small dim" style={{ marginTop: 12 }}>Ждут ответа: {data.outgoing.map((n) => <span key={n} className="badge">{n}<button onClick={() => act('decline', n)} aria-label="Отозвать" style={{ lineHeight: 0 }}><Icon name="x" size={11} /></button></span>)}</div>}
          </section>

          {selectedChat && data && data.friends.some((f) => f.username === selectedChat) && (
            <section className="card col">
              <div className="row between"><h3 style={{ margin: 0 }}>Переписка с {selectedChat}</h3><button className="btn sm" onClick={() => setSelectedChat('')}>Закрыть</button></div>
              <div className="col" style={{ minHeight: 150, maxHeight: 300, overflowY: 'auto', gap: 8, padding: 8, borderRadius: 10, background: 'var(--bg)' }}>
                {!chatMessages.length && <div className="empty small">Сообщений пока нет. Напишите первым!</div>}
                {chatMessages.map((m) => <div key={m.id} style={{ alignSelf: m.from === st.username ? 'flex-end' : 'flex-start', maxWidth: '82%', padding: '8px 11px', borderRadius: 12, background: m.from === st.username ? 'var(--accent-soft)' : 'var(--bg-2)' }}><div className="small dim">{m.from} · {new Date(m.at).toLocaleString()}</div><div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.message}</div></div>)}
              </div>
              <div className="row"><input className="input grow" maxLength={1000} placeholder="Сообщение…" value={chatDraft} onChange={(e) => setChatDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendMessage()} /><button className="btn primary" disabled={!chatDraft.trim() || chatBusy} onClick={sendMessage}>{chatBusy ? <span className="spinner" /> : <Icon name="send" />}Отправить</button></div>
              <span className="small dim">Личные сообщения доступны только взаимным друзьям. Хранится до 200 последних сообщений в переписке.</span>
            </section>
          )}

          <div className="grid g2" style={{ alignItems: 'start' }}><MyInvite st={st} toast={toast} /><AcceptInvite reload={reload} toast={toast} /></div>

          <section className="card col">
            <div className="row between"><div><h3 style={{ margin: 0 }}>Мой сервер для друзей</h3><div className="dim small" style={{ marginTop: 4 }}>Пока вы в игре, друзья видят этот адрес и заходят одной кнопкой</div></div><Toggle on={share.enabled} onChange={(v) => setCfg({ social: { share: { ...share, enabled: v } } })} /></div>
            <div className="grid g3">
              <div className="field"><label>Адрес</label><input className="input" placeholder="play.example.com или 26.1.2.3" value={share.host} onChange={(e) => setCfg({ social: { share: { ...share, host: e.target.value.trim() } } })} /></div>
              <div className="field"><label>Порт</label><input className="input" type="number" min="1" max="65535" value={share.port} onChange={(e) => setCfg({ social: { share: { ...share, port: Number(e.target.value) || 25565 } } })} /></div>
              <div className="field"><label>Название</label><input className="input" maxLength={40} placeholder="Наш мир" value={share.name} onChange={(e) => setCfg({ social: { share: { ...share, name: e.target.value } } })} /></div>
            </div>
            <span className="dim small">Лаунчер подключает к серверу по адресу. Свой сервер Minecraft (или мир по локальной сети через VPN) должен быть запущен и доступен друзьям. Версия игры у друга выбирается такая же, как у вас.</span>
          </section>
        </>
      )}
    </div>
  );
}
