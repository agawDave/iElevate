// A module's pre-assessment capability as a percentage, and how it was computed:
// Never = 0%, With help = 50%, On my own = 100%, averaged with each question's
// weight (the admin's 1 to 5). Mirrors backend/src/lib/elevateSkillCheck.js,
// where a module under 100% is one the beneficiary learns.

const ANSWERS = [
  { label: 'Never', percent: 0 },
  { label: 'With help', percent: 50 },
  { label: 'On my own', percent: 100 },
];

// From the saved answers when there are any; results saved before those were
// kept only have the level (0 to 2).
export function capabilityOf(result) {
  const rows = result.breakdown;
  if (!rows?.length) return Math.round(Number(result.level) * 50);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  return Math.round(rows.reduce((sum, row) => sum + ANSWERS[row.rating].percent * row.weight, 0) / total);
}

export function CapabilityBreakdown({ result }) {
  const rows = result.breakdown;
  if (!rows?.length) return null;
  const capability = capabilityOf(result);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  return (
    <details className="mt-1 text-xs text-slate-600">
      <summary className="cursor-pointer font-medium text-brand-600 hover:underline">How {capability}% was computed</summary>
      <table className="mt-1.5 w-full">
        <thead className="text-left text-slate-400">
          <tr>
            <th className="py-0.5 pr-3 font-normal">Question</th>
            <th className="py-0.5 pr-3 font-normal">Answer</th>
            <th className="py-0.5 pr-3 text-right font-normal">Score</th>
            <th className="py-0.5 text-right font-normal">Weight</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              <td className="py-0.5 pr-3">{row.prompt}</td>
              <td className="whitespace-nowrap py-0.5 pr-3">{ANSWERS[row.rating].label}</td>
              <td className="py-0.5 pr-3 text-right">{ANSWERS[row.rating].percent}%</td>
              <td className="py-0.5 text-right">× {row.weight}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 font-medium text-slate-700">
        ({rows.map((row) => `${ANSWERS[row.rating].percent} × ${row.weight}`).join(' + ')}) ÷ {total} = {capability}%
      </p>
      <p className="text-slate-400">Never = 0%, With help = 50%, On my own = 100%. Under 100%, the module goes into the learning plan.</p>
    </details>
  );
}
