import { Wheat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_LOAVES, MIN_AUTOLYSE } from '@/domain/recipes';
import { Panel } from './Panel';
import { NumberField, SettingField, spec } from './NumberField';
import { bowlNote, g } from './text';

/**
 * "Your batch" on the Schedule tab: the loaf count, how many loaves one mix makes, the autolyse, and the dough it
 * makes. `leavenFirst` is a recipe with the leaven in its initial mix, whose autolyse is the rest after that mix.
 * `maxAutolyse` is the recipe's longest autolyse or rest; the shortest is 15 minutes for every recipe (decision 23).
 */
export function BatchCard({
  weight,
  total,
  hydration,
  count,
  mixCapacity,
  bowls,
  leavenFirst,
  maxAutolyse,
  onMixCapacity,
  onViewIngredients,
}: {
  weight?: number;
  total?: number;
  hydration: number;
  count: number;
  mixCapacity: number;
  bowls: number;
  leavenFirst: boolean;
  maxAutolyse: number;
  onMixCapacity: (loaves: number) => void;
  onViewIngredients: () => void;
}) {
  return (
    <Panel title="Your batch" icon={<Wheat size={18} />} className="setup-card">
      <div className="field-grid">
        <SettingField spec={{ ...spec('count', 'Number of loaves', 'loaves', 1, 1), max: MAX_LOAVES }} />
        <NumberField
          spec={{
            cell: 'mix-capacity',
            label: 'One mix makes up to',
            unit: 'loaves',
            min: 1,
            max: MAX_LOAVES,
            step: 1,
          }}
          value={mixCapacity}
          onChange={onMixCapacity}
          note={bowlNote(count, bowls)}
        />
        <SettingField
          spec={{
            cell: 'autolyse',
            label: 'Autolyse',
            unit: 'min',
            min: MIN_AUTOLYSE,
            max: maxAutolyse,
            step: 1,
          }}
        />
      </div>
      <p className="field-note">
        {leavenFirst
          ? 'The leaven is already in, so every later step moves with the autolyse.'
          : 'It ends as the leaven is ready, so only its start moves.'}
      </p>
      <div className="batch-facts">
        <span>
          <strong>{weight === undefined ? '—' : g(weight)} g</strong> per loaf
        </span>
        <span>
          <strong>{total === undefined ? '—' : g(total)} g</strong> total dough
        </span>
        <span>
          <strong>{Math.round(hydration)}%</strong> total hydration
        </span>
      </div>
      <Button variant="link" className="text-link" onClick={() => onViewIngredients()}>
        View ingredients
      </Button>
    </Panel>
  );
}
