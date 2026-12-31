import React, { useLayoutEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { pinNames } from '../../shared/map/locations';
import type { MapBorder } from '../../shared/map/mapTypes';
import type { ParsedNote } from '../../shared/types';
import type { Card, MapEngine } from './engine';
import { BorderColors, NameField } from './MapPanel';

interface CardProps {
  engine: MapEngine;
  readOnly: boolean;
  notes: Record<string, ParsedNote>;
  onOpenNote: (path: string) => void;
}
export const cardKey = (c: NonNullable<Card>): string => `${c.kind}:${'id' in c ? c.id : 'pin' in c ? c.pin : c.pins.join()}`;

/** What is at the point that was clicked, or a question about it. */
export const MapCard: React.FC<CardProps & { card: NonNullable<Card> }> = ({ engine, readOnly, notes, card, onOpenNote }) => {
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  useLayoutEffect(() => {
    const el = box.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const put = () => {
      const [x, y] = engine.toScreen(...card.at);
      const right = x + 18 + el.offsetWidth < host.clientWidth - 10;
      el.style.left = `${Math.max(10, right ? x + 18 : x - 18 - el.offsetWidth)}px`;
      el.style.top = `${Math.max(56, Math.min(host.clientHeight - el.offsetHeight - 76, y - el.offsetHeight / 2))}px`;
    };
    put();
    const size = new ResizeObserver(put);
    size.observe(el);
    return () => size.disconnect();
  }, [engine, card]);
  const close = () => engine.closeCard();

  let body: React.ReactNode = null;
  if (card.kind === 'name') {
    const pin = engine.doc.notes.find((n) => n.id === card.pin);
    if (!pin) return null;
    const save = () => (name.trim() ? engine.nameSpot(pin.id, name.trim()) : close());
    body = (
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h2>What is this place called?</h2>
        <p>There is no place or border here yet, so “{notes[pin.file]?.title ?? pin.file}” has no location of its own.</p>
        <input className="low-input" autoFocus aria-label="Name of the place" value={name} maxLength={80} placeholder="Name of the place" onChange={(e) => setName(e.target.value)} />
        <div className="map-row">
          <button type="submit" className="low-btn primary" disabled={!name.trim()}>Name it</button>
          <button type="button" className="low-btn" onClick={close}>Leave it open</button>
        </div>
      </form>
    );
  } else if (card.kind === 'border') {
    const b = engine.doc.borders.find((q) => q.id === card.id) as MapBorder | undefined;
    if (!b) return null;
    const inside = engine.doc.notes.filter((n) => pinNames(engine.doc, n).includes(b.name));
    body = engine.tool === 'borders' ? (
      <form onSubmit={(e) => { e.preventDefault(); close(); engine.choose(null); }}>
        <NameField label="Name of this area" value={b.name} autoFocus onSave={(v) => engine.updateBorder(b.id, { name: v })} />
        <BorderColors value={b.c} onPick={(c) => { engine.setOption('border', c); engine.updateBorder(b.id, { c }); }} />
        <div className="map-row">
          <button type="submit" className="low-btn primary">Done</button>
          <button type="button" className="low-btn" onClick={() => engine.removeBorder(b.id)}>Remove</button>
        </div>
      </form>
    ) : (
      <>
        <h2>{b.name}</h2>
        <p>{inside.length ? `${inside.length} ${inside.length === 1 ? 'note' : 'notes'} inside` : 'No notes inside yet.'}</p>
        <PinList pins={inside.slice(0, 30).map((n) => n.id)} {...{ engine, notes, readOnly, onOpenNote }} />
      </>
    );
  } else if (card.kind === 'place') {
    const q = engine.doc.places.find((x) => x.id === card.id);
    if (!q) return null;
    const pins = engine.doc.notes.filter((n) => n.place === q.id).map((n) => n.id);
    body = (
      <>
        <h2>{q.name}</h2>
        <small>{engine.whereIs({ x: q.x, y: q.y, place: q.id }).slice(0, -1).join(' › ')}</small>
        {pins.length ? <PinList pins={pins} {...{ engine, notes, readOnly, onOpenNote }} /> : <p>No notes here yet.</p>}
        {!readOnly && (
          <div className="map-row">
            <button className="low-btn" onClick={() => { engine.pick('notes'); engine.say(`Pick a note, then click ${q.name}.`, 8000); }}>Add a note</button>
            <button className="low-btn" onClick={() => { engine.pick('places'); engine.choose({ kind: 'place', id: q.id }); }}>Edit place</button>
          </div>
        )}
      </>
    );
  } else {
    const pins = card.pins.filter((id) => engine.doc.notes.some((n) => n.id === id));
    if (!pins.length) return null;
    const first = engine.doc.notes.find((n) => n.id === pins[0])!;
    body = (
      <>
        <small>{engine.whereIs(first).join(' › ')}</small>
        <PinList pins={pins} {...{ engine, notes, readOnly, onOpenNote }} />
      </>
    );
  }
  return (
    <div className="map-card" ref={box} role="dialog" aria-label="On the map" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); engine.focus(); } }}>
      <button className="icon-btn map-close" aria-label="Close" title="Close" onClick={close}><X size={15} /></button>
      {body}
    </div>
  );
};

const PinList: React.FC<{ engine: MapEngine; pins: string[]; notes: Record<string, ParsedNote>; readOnly: boolean; onOpenNote: (path: string) => void }> = ({ engine, pins, notes, readOnly, onOpenNote }) => (
  <div className="map-pins">
    {pins.map((id) => {
      const pin = engine.doc.notes.find((n) => n.id === id);
      if (!pin) return null;
      const note = notes[pin.file];
      return (
        <div key={id} className="map-pin">
          <button disabled={!note} title={pin.file} onClick={() => onOpenNote(pin.file)}>
            <FileText size={15} aria-hidden="true" />
            <span>
              <b>{note?.title ?? pin.file}</b>
              {note ? note.excerpt && <small>{note.excerpt.slice(0, 120)}</small> : <small>This note isn’t in the vault.</small>}
            </span>
          </button>
          {!readOnly && <button className="icon-btn" aria-label={`Take ${note?.title ?? pin.file} off the map`} title="Take off the map" onClick={() => engine.removePin(id)}><X size={14} /></button>}
        </div>
      );
    })}
  </div>
);
