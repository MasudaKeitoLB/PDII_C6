import { useState } from 'react';
import { Button } from '../../components/Button';
import { Chevron } from '../../components/Chevron';
import { Hero } from '../../components/Hero';
import { ItemSprite } from '../../components/ItemSprite';
import pressable from '../../components/pressable.module.css';
import { Heading, Note, Screen } from '../../components/Screen';
import { ITEMS, itemDef, type ItemDef } from '../../data/items';
import { useAppState, useUser } from '../../flow/AppState';
import { now } from '../../lib/dates';
import { itemCounts, playOf, wear, type Look } from '../../lib/play';
import { playSound } from '../../lib/sound';
import { updatePlay } from '../../lib/store';
import s from './play.module.css';

type Slot = 'hat' | 'cloth' | 'tool';
const SLOTS: readonly { slot: Slot; label: string }[] = [
  { slot: 'hat', label: 'ぼうし' },
  { slot: 'cloth', label: 'きもの' },
  { slot: 'tool', label: 'つえ' },
];
const FIRST_LOOK = 'はじめの すがた';
const ALL_ITEMS: readonly ItemDef[] = ITEMS;

/**
 * T-03 着がえ（S-09）：はじめに 着ける所（ぼうし・きもの・つえ）を えらび、次に 持っている ものから えらぶ。
 * 押すと その場で 上の 主人公が 着がえる（決める ボタンを 押し忘れても のこる）
 */
export function DressScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const { look } = playOf(user);
  const counts = itemCounts(playOf(user));
  const owned = (slot: Slot) => ALL_ITEMS.filter((i) => i.slot === slot && counts[i.id] > 0);
  const [slot, setSlot] = useState<Slot | null>(null);

  if (slot === null) {
    return (
      <Screen key="slots" title="着がえ" onBack={() => navigate('treasure')}>
        <Heading className={s.heading}>着がえ</Heading>
        <Preview look={look} />
        <div className={s.rows}>
          {SLOTS.map(({ slot: id, label }) => (
            <PlayRow key={id} item={look[id]} label={label} text={itemDef(look[id] ?? '')?.name ?? FIRST_LOOK} onClick={() => setSlot(id)} chevron />
          ))}
        </div>
      </Screen>
    );
  }

  const { label } = SLOTS.find((x) => x.slot === slot)!;
  const items = owned(slot);
  const choose = (item: string | null) => updatePlay(user.id, (p) => wear(p, slot, item, now().toISOString()));
  return (
    <Screen key={slot} title={`着がえ ${label}`} onBack={() => setSlot(null)} footer={<Button onClick={() => setSlot(null)}>これに する</Button>}>
      <Heading className={s.heading}>{label}を えらぶ</Heading>
      <Preview look={look} />
      <div className={s.choices} role="radiogroup" aria-label={label}>
        <PlayRow item={null} label={FIRST_LOOK} checked={look[slot] === null} onClick={() => choose(null)} />
        {items.map((i) => (
          <PlayRow key={i.id} item={i.id} label={i.name} text={i.note} checked={look[slot] === i.id} onClick={() => choose(i.id)} />
        ))}
      </div>
      {items.length === 0 && <Note className={s.none}>{label}は まだ ありません。ガチャや ごほうびで 手に入ります</Note>}
    </Screen>
  );
}

/** いまの すがた。一覧を 送っても 上に のこる */
function Preview({ look }: { look: Look }) {
  const names = SLOTS.map(({ slot, label }) => `${label}は ${itemDef(look[slot] ?? '')?.name ?? FIRST_LOOK}`).join('、');
  return (
    <div className={s.previewWrap}>
      <div className={s.preview} role="img" aria-label={`いまの すがた。${names}`} data-look={[look.hat, look.cloth, look.tool].join('|')}>
        <div className={s.previewHero}>
          <Hero pose="stand" look={look} />
        </div>
      </div>
    </div>
  );
}

interface PlayRowProps {
  /** 絵に 出す もの。null は 何も 着けていない */
  item: string | null;
  label: string;
  text?: string;
  /** えらぶ 行の とき：えらんでいるか */
  checked?: boolean;
  chevron?: boolean;
  onClick: () => void;
}

/** ものの 絵・名前・説明の 行。行 全体が 押せる */
function PlayRow({ item, label, text, checked, chevron = false, onClick }: PlayRowProps) {
  return (
    <button
      type="button"
      role={checked === undefined ? undefined : 'radio'}
      aria-checked={checked}
      className={[pressable.pressable, pressable.shallow, s.itemRow, checked && s.itemOn].filter(Boolean).join(' ')}
      onClick={() => {
        onClick();
        playSound('tap');
      }}
    >
      <span className={item ? s.itemIcon : `${s.itemIcon} ${s.itemNone}`}>{item && <ItemSprite id={item} size={44} />}</span>
      <span className={s.itemTexts}>
        <span className={s.itemName}>{label}</span>
        {text && <span className={s.itemText}>{text}</span>}
      </span>
      {chevron && <Chevron />}
    </button>
  );
}
