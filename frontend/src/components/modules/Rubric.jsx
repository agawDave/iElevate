// The specialist's rating of an activity output: three criteria scored from
// 1 (needs work) to 4 (excellent), all required, and a comment.
export const RUBRIC_ITEMS = [
  { key: 'content', label: 'Content' },
  { key: 'completeness', label: 'Completeness' },
  { key: 'effort', label: 'Effort' },
];
export const EMPTY_RUBRIC = { content: null, completeness: null, effort: null };
const SCORES = [1, 2, 3, 4];

export const rubricTotal = (rubric) => RUBRIC_ITEMS.reduce((sum, item) => sum + (rubric[item.key] || 0), 0);
export const rubricComplete = (rubric) => RUBRIC_ITEMS.every((item) => rubric[item.key]);

// "Rubric 11 of 12 · Content 4 · Completeness 3 · Effort 4"
export function RubricSummary({ rubric, className = '' }) {
  if (!rubric) return null;
  return (
    <p className={`text-sm text-slate-700 ${className}`}>
      <span className="font-semibold">Rubric {rubricTotal(rubric)} of {RUBRIC_ITEMS.length * 4}</span>
      {RUBRIC_ITEMS.map((item) => <span key={item.key} className="text-slate-500"> · {item.label} {rubric[item.key]}</span>)}
    </p>
  );
}

// Picking a score for each criterion.
export function RubricInput({ value, onChange }) {
  return (
    <fieldset className="mt-2">
      <legend className="text-xs font-medium text-slate-600">Rubric <span className="font-normal text-slate-500">(1 = needs work, 4 = excellent)</span></legend>
      <div className="mt-1 space-y-1">
        {RUBRIC_ITEMS.map((item) => (
          <div key={item.key} className="flex items-center gap-2">
            <span className="w-28 text-sm text-slate-700">{item.label}</span>
            <div className="flex gap-1" role="radiogroup" aria-label={item.label}>
              {SCORES.map((score) => {
                const selected = value[item.key] === score;
                return (
                  <button
                    key={score}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${item.label} ${score}`}
                    onClick={() => onChange({ ...value, [item.key]: score })}
                    className={`h-8 w-8 rounded-full border text-xs font-semibold ${selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-slate-600 hover:border-brand-400'}`}
                  >
                    {score}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {rubricComplete(value) && <p className="mt-1 text-xs font-semibold text-slate-700">Total {rubricTotal(value)} of {RUBRIC_ITEMS.length * 4}</p>}
    </fieldset>
  );
}
