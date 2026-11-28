import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { Addition, Kind } from '@/domain/schedule';
import { g } from './text';

/** One list of tick-offs. `place` keeps the Up next card's ids apart from the timeline's. */
function List({
  place,
  label,
  additions,
  added,
  onAdded,
}: {
  place: 'now' | 'timeline';
  label: string;
  additions: Addition[];
  added: string[];
  onAdded: (id: string, added: boolean) => void;
}) {
  return (
    <ul className="additions" aria-label={label}>
      {additions.map((a) => {
        const id = `${place}-add-${a.id.replaceAll(':', '-')}`;
        return (
          <li key={a.id}>
            <Checkbox id={id} checked={added.includes(a.id)} onCheckedChange={(v) => onAdded(a.id, v === true)} />
            <Label htmlFor={id}>
              {a.name}{' '}
              <span className="addition-weight">{a.measure === undefined ? `${g(a.grams)} g` : a.measure}</span>
            </Label>
            {a.parts && (
              <ul className="addition-parts" aria-label={`${a.name}: what it is made of`}>
                {a.parts.map((p) => (
                  <li className="addition-part" key={p.name}>
                    {p.name} <span className="addition-weight">{g(p.grams)} g</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the single list is called, by the step it belongs to, so the leaven's and autolyse's lists aren't the final mix's. */
const LABELS: Partial<Record<Kind, string>> = {
  leaven: 'Mix for the leaven',
  autolyse: 'Mix for the autolyse',
  prep: 'What you need',
};

/**
 * What a mixing step adds to the dough, each with its own tick-off, so none hides in a sentence. Mixed in several
 * bowls, each bowl has its own list, so the salt can't go into one and be missed in the other.
 */
export function Additions({
  place,
  kind,
  additions,
  added,
  onAdded,
}: {
  place: 'now' | 'timeline';
  kind: Kind;
  additions: Addition[];
  added: string[];
  onAdded: (id: string, added: boolean) => void;
}) {
  const bowls = [...new Set(additions.map((a) => a.bowl ?? 0))];
  if (bowls.length === 1 && bowls[0] === 0)
    return (
      <List
        place={place}
        label={LABELS[kind] ?? 'Add to the dough'}
        additions={additions}
        added={added}
        onAdded={onAdded}
      />
    );
  return (
    <div className="additions-bowls">
      {bowls.map((bowl) => (
        <div key={bowl}>
          <p className="additions-bowl">Bowl {bowl}</p>
          <List
            place={place}
            label={kind === 'autolyse' ? `Mix in bowl ${bowl} for the autolyse` : `Add to bowl ${bowl}`}
            additions={additions.filter((a) => a.bowl === bowl)}
            added={added}
            onAdded={onAdded}
          />
        </div>
      ))}
    </div>
  );
}
