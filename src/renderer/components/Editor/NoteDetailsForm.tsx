import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronRight, Hash, MapPin, Plus, Tag, Trash2, Users, X } from 'lucide-react';
import type { ChronologyIndex } from '../../../shared/chronology/chronology';
import { resolveWhen } from '../../../shared/chronology/chronology';
import {
  cleanPropertyKey, moveTextTags, readNoteDetails, removeProperty, setFieldTags, setLifespan, setProperty, tagFieldOf, tagLabel, toTags,
  type TagField,
} from '../../../shared/noteDetails';
import { emitTagClick, lifespanTagTitle } from '../../tags/tagEvents';

interface Props {
  notePath: string;
  content: string;
  allTags: Array<{ tag: string; count: number }>;
  chronologyIndex: ChronologyIndex | null;
  /** Reading views and view-only collaborators: tags are shown but can't be changed. */
  readOnly: boolean;
  /** Change the note's text. The function gets the latest text. */
  onEdit: (change: (text: string) => string) => void;
  onEditAsText: () => void;
}

const OPEN_KEY = 'osmium.noteDetails.open';
const loadOpen = () => {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch {
    return true;
  }
};

interface Suggestion {
  value: string;
  label: string;
  detail?: string;
}

/** A text box with a pick list under it. Enter, comma or a click adds; arrows move. */
const SuggestInput: React.FC<{
  id?: string;
  label: string;
  value: string;
  placeholder?: string;
  suggestions: Suggestion[];
  invalid?: boolean;
  describedBy?: string;
  onType: (text: string) => void;
  onCommit: (text: string, how: 'key' | 'pick' | 'blur') => void;
  onBackspaceEmpty?: () => void;
}> = ({ id, label, value, placeholder, suggestions, invalid, describedBy, onType, onCommit, onBackspaceEmpty }) => {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const listId = useId();
  const shown = open ? suggestions.slice(0, 40) : [];
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  const pick = (s: Suggestion) => {
    onCommit(s.value, 'pick');
    setIndex(-1);
    setOpen(false);
  };
  return (
    <span className="nd-suggest">
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={shown.length > 0}
        aria-controls={listId}
        aria-activedescendant={index >= 0 ? `${listId}-${index}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onType(e.target.value);
          setIndex(-1);
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          setIndex(-1);
          onCommit(value, 'blur');
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!suggestions.length) return;
            e.preventDefault();
            setOpen(true);
            const n = Math.min(40, suggestions.length);
            setIndex((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i <= 0 ? n : i) - 1));
          } else if (e.key === 'Enter' || (e.key === 'Tab' && index >= 0)) {
            e.preventDefault();
            if (index >= 0 && shown[index]) pick(shown[index]);
            else {
              setOpen(false); // the list would cover the fields below
              onCommit(value, 'key');
            }
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === 'Backspace' && !value) {
            setOpen(false);
            onBackspaceEmpty?.();
          }
        }}
      />
      {shown.length > 0 && (
        <ul className="nd-list" id={listId} role="listbox" aria-label={`${label} suggestions`} ref={listRef}>
          {shown.map((s, i) => (
            <li
              key={s.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === index}
              className={i === index ? 'active' : ''}
              onMouseDown={(e) => {
                e.preventDefault(); // keep the focus, so blur doesn't add the half-typed text
                pick(s);
              }}
            >
              <span>{s.label}</span>
              {s.detail && <small>{s.detail}</small>}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
};

const FIELDS: Record<TagField, { label: string; icon: React.ReactNode; placeholder: string }> = {
  tag: { label: 'Tags', icon: <Tag size={14} />, placeholder: 'Add a tag' },
  location: { label: 'Location', icon: <MapPin size={14} />, placeholder: 'Add a place' },
  group: { label: 'Group', icon: <Users size={14} />, placeholder: 'Add a group' },
};

const Chip: React.FC<{ tag: string; note?: string; onRemove?: () => void }> = ({ tag, note, onRemove }) => (
  <span className={`nd-chip nd-${tagFieldOf(tag)}${note ? ' in-text' : ''}`}>
    <button
      className="nd-chip-name"
      title={note ? `${note} Click to see notes with this tag.` : `See notes with #${tag}`}
      onClick={(e) => emitTagClick(tag, e.clientX, e.clientY)}
    >
      {tagLabel(tag)}
    </button>
    {onRemove && (
      <button className="nd-chip-x" aria-label={`Remove ${tagLabel(tag)}`} title="Remove" onClick={onRemove}>
        <X size={12} />
      </button>
    )}
  </span>
);

const PlaceChip: React.FC<{ place: string; onRemove?: () => void }> = ({ place, onRemove }) => (
  <span className="nd-chip nd-location" title="Saved as the note's location property">
    <span className="nd-chip-name">{place}</span>
    {onRemove && (
      <button className="nd-chip-x" aria-label={`Remove ${place}`} title="Remove" onClick={onRemove}>
        <X size={12} />
      </button>
    )}
  </span>
);

const TagRow: React.FC<{
  field: TagField;
  tags: string[];
  textTags: string[];
  place?: string;
  allTags: Props['allTags'];
  onEdit: Props['onEdit'];
}> = ({ field, tags, textTags, place, allTags, onEdit }) => {
  const [typed, setTyped] = useState('');
  const { label, icon, placeholder } = FIELDS[field];
  const suggestions = useMemo(() => {
    const have = new Set([...tags, ...textTags].map((t) => t.toLowerCase()));
    const q = typed.trim().replace(/^#/, '').toLowerCase();
    const plain = q.replace(/\s+/g, '-');
    return allTags
      .filter((t) => tagFieldOf(t.tag) === field && !/^(start|end)\//i.test(t.tag) && !have.has(t.tag.toLowerCase()))
      .map((t) => ({ t, at: t.tag.toLowerCase().slice(field === 'tag' ? 0 : field.length + 1).indexOf(plain) }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => Number(a.at > 0) - Number(b.at > 0) || b.t.count - a.t.count)
      .map(({ t }) => ({ value: t.tag, label: tagLabel(t.tag), detail: t.count === 1 ? '1 note' : `${t.count} notes` }));
  }, [allTags, field, tags, textTags, typed]);

  const add = (text: string) => {
    const next = toTags(field, text);
    setTyped('');
    if (next.length) onEdit((c) => setFieldTags(c, field, [...readNoteDetails(c)[field], ...next]));
  };
  const remove = (tag: string) => onEdit((c) => setFieldTags(c, field, readNoteDetails(c)[field].filter((t) => t !== tag)));

  return (
    <div className={`nd-row nd-row-${field}`}>
      <span className="nd-label">
        {icon} {label}
      </span>
      <span className="nd-field">
        {place && <PlaceChip place={place} onRemove={() => onEdit((c) => removeProperty(c, 'location'))} />}
        {tags.map((t) => (
          <Chip key={t} tag={t} onRemove={() => remove(t)} />
        ))}
        {textTags.map((t) => (
          <Chip key={`text-${t}`} tag={t} note="Written in the note's text." />
        ))}
        <SuggestInput
          label={placeholder}
          value={typed}
          placeholder={placeholder}
          suggestions={suggestions}
          onType={(v) => (v.endsWith(',') ? add(v) : setTyped(v))}
          onCommit={add}
          onBackspaceEmpty={() => tags.length && remove(tags[tags.length - 1])}
        />
      </span>
    </div>
  );
};

const DateRow: React.FC<{
  which: 'start' | 'end';
  value: string;
  fromText: string | null;
  index: ChronologyIndex | null;
  onEdit: Props['onEdit'];
}> = ({ which, value, fromText, index, onEdit }) => {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  const errorId = useId();
  const label = which === 'start' ? 'Starts' : 'Ends';
  const eras = index?.eras ?? [];
  const error = useMemo(() => {
    const v = typed.trim();
    if (!v || !index) return null;
    const r = resolveWhen(v, index.calendar, new Map(index.eras.map((e) => [e.name.toLowerCase(), e])));
    return r.ok ? null : r.error;
  }, [typed, index]);
  const q = typed.trim().toLowerCase();
  const suggestions = eras
    .filter((e) => q === value.trim().toLowerCase() || e.name.toLowerCase().includes(q))
    .filter((e) => e.name !== value)
    .map((e) => ({ value: e.name, label: e.name, detail: `${e.startYear}–${e.endYear}` }));
  const commit = (v: string) => {
    setTyped(v);
    if (v.trim() !== value.trim()) onEdit((c) => setLifespan(c, which, v));
  };
  return (
    <div className="nd-row" title="A year, a date such as 1350-03, or the name of an era">
      <span className="nd-label">
        <CalendarClock size={14} /> {label}
      </span>
      <span className={`nd-field nd-date${error ? ' invalid' : ''}`}>
        <SuggestInput
          label={label}
          value={typed}
          placeholder={fromText ? `${fromText} (from the text)` : 'Year or era'}
          suggestions={suggestions}
          invalid={Boolean(error)}
          describedBy={error ? errorId : undefined}
          onType={setTyped}
          onCommit={commit}
        />
        {value && (
          <button className="nd-chip-x" aria-label={`Clear ${label}`} title="Clear" onClick={() => commit('')}>
            <X size={13} />
          </button>
        )}
        {error && (
          <small id={errorId} className="nd-error" role="status">
            {error}
          </small>
        )}
      </span>
    </div>
  );
};

const PropertyRow: React.FC<{ name: string; text: string; editable: boolean; onEdit: Props['onEdit']; onEditAsText: () => void }> = ({
  name, text, editable, onEdit, onEditAsText,
}) => {
  const [typed, setTyped] = useState(text);
  useEffect(() => setTyped(text), [text]);
  const save = () => typed !== text && onEdit((c) => setProperty(c, name, typed));
  return (
    <div className="nd-row">
      <span className="nd-label" title={name}>
        <Hash size={14} /> <span>{name}</span>
      </span>
      <span className="nd-field">
        {editable ? (
          <input
            aria-label={name}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
              if (e.key === 'Escape') setTyped(text);
            }}
          />
        ) : (
          <button className="nd-raw" title="This one has several parts. Click to edit it as text." onClick={onEditAsText}>
            {text}
          </button>
        )}
        <button className="nd-chip-x" aria-label={`Remove ${name}`} title="Remove" onClick={() => onEdit((c) => removeProperty(c, name))}>
          <Trash2 size={13} />
        </button>
      </span>
    </div>
  );
};

export const NoteDetailsForm: React.FC<Props> = ({ notePath, content, allTags, chronologyIndex, readOnly, onEdit, onEditAsText }) => {
  const [open, setOpen] = useState(loadOpen);
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => setAdding(null), [notePath]);
  const d = useMemo(() => readNoteDetails(content), [content]);
  if (d.error) return null; // The workspace shows the mistake, and the text stays visible to fix it.

  const all = [...d.tag, ...d.location, ...d.group];
  const life = [d.start || d.textStart, d.end || d.textEnd];
  const summary = (
    <span className="nd-summary">
      {d.place && <PlaceChip place={d.place} />}
      {all.map((t) => (
        <Chip key={t} tag={t} />
      ))}
      {d.textTags.map((t) => (
        <Chip key={`text-${t}`} tag={t} note={lifespanTagTitle(t) ?? "Written in the note's text."} />
      ))}
      {(life[0] || life[1]) && (
        <span className="nd-life">
          <CalendarClock size={13} /> {life[0] || '…'} – {life[1] || '…'}
        </span>
      )}
      {(readOnly || !open) &&
        d.properties.map((p) => (
          <span key={p.key} className="nd-prop" title={p.text}>
            <b>{p.key}</b> {p.text}
          </span>
        ))}
    </span>
  );

  const filled = all.length + d.textTags.length + d.properties.length > 0 || Boolean(d.place || life[0] || life[1]);
  if (readOnly) return filled ? <div className="note-details closed">{summary}</div> : null;

  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    } catch {
      // Only remembered until Nebulore closes.
    }
  };
  const newKey = adding === null ? null : cleanPropertyKey(adding);
  const taken = newKey !== null && ['tags', 'tag', 'start', 'end', 'font', ...(d.place ? ['location'] : []), ...d.properties.map((p) => p.key.toLowerCase())].includes(newKey.toLowerCase());
  const addProperty = () => {
    if (newKey && !taken) onEdit((c) => setProperty(c, newKey, ''));
    if (!adding?.trim() || (newKey && !taken)) setAdding(null);
  };

  return (
    <section className={`note-details ${open ? 'open' : 'closed'}`} aria-label="Note details">
      {open ? (
        <>
          <div className="nd-head">
            <button className="nd-toggle" aria-expanded onClick={toggle}>
              <ChevronDown size={14} /> Details
            </button>
            <TagRow field="tag" tags={d.tag} textTags={d.textTags.filter((t) => tagFieldOf(t) === 'tag')} allTags={allTags} onEdit={onEdit} />
            <div className="nd-actions">
              {adding === null ? (
                <button className="nd-link" onClick={() => setAdding('')}>
                  <Plus size={13} /> Add a field
                </button>
              ) : (
                <span className="nd-new">
                  <input
                    autoFocus
                    aria-label="Name of the new field"
                    placeholder="Field name, then Enter"
                    value={adding}
                    onChange={(e) => setAdding(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) addProperty();
                      if (e.key === 'Escape') setAdding(null);
                    }}
                    onBlur={addProperty}
                  />
                  {adding.trim() && (taken || !newKey) && (
                    <small className="nd-error">{taken ? 'This note already has that field.' : 'Use letters, digits, spaces, - and _.'}</small>
                  )}
                </span>
              )}
              {d.movable > 0 && (
                <button
                  className="nd-link"
                  title="Takes #tags that stand on lines of their own out of the text and puts them in these fields. Tags inside sentences stay."
                  onClick={() => onEdit(moveTextTags)}
                >
                  <Tag size={13} /> Move {d.movable} {d.movable === 1 ? 'tag' : 'tags'} here
                </button>
              )}
              <button className="nd-link nd-end" onClick={onEditAsText}>
                Edit as text
              </button>
            </div>
          </div>
          <div className="nd-form">
            <TagRow field="location" place={d.place} tags={d.location} textTags={d.textTags.filter((t) => tagFieldOf(t) === 'location')} allTags={allTags} onEdit={onEdit} />
            <TagRow field="group" tags={d.group} textTags={d.textTags.filter((t) => tagFieldOf(t) === 'group')} allTags={allTags} onEdit={onEdit} />
            <DateRow which="start" value={d.start} fromText={d.textStart} index={chronologyIndex} onEdit={onEdit} />
            <DateRow which="end" value={d.end} fromText={d.textEnd} index={chronologyIndex} onEdit={onEdit} />
            {d.properties.map((p) => (
              <PropertyRow key={p.key} name={p.key} text={p.text} editable={p.editable} onEdit={onEdit} onEditAsText={onEditAsText} />
            ))}
          </div>
        </>
      ) : (
        <>
          <button className="nd-toggle" aria-expanded={false} onClick={toggle}>
            <ChevronRight size={14} /> Details
          </button>
          {filled ? (
            summary
          ) : (
            <button className="nd-link" onClick={toggle}>
              <Plus size={13} /> Add tags, a place or dates
            </button>
          )}
        </>
      )}
    </section>
  );
};
