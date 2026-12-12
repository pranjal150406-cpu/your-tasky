const STRENGTH_LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];

/** What the password still lacks, one entry per missing point. */
function missingParts(pw: string): string[] {
  return [
    pw.length < 8 && '8+ characters',
    !(/[a-z]/.test(pw) && /[A-Z]/.test(pw)) && 'upper & lower case',
    !/\d/.test(pw) && 'a number',
    !/[^A-Za-z0-9]/.test(pw) && 'a symbol',
  ].filter((part): part is string => Boolean(part));
}

/** 0–4: one point each for length, mixed case, a number and a symbol. */
function passwordScore(pw: string): number {
  const score = 4 - missingParts(pw).length;
  return pw.length < 8 ? Math.min(score, 1) : score;
}

/** Four coloured bars, a label and a tip on what would make it stronger; slides open once the user starts typing. */
export default function PasswordStrength({ password, show = true }: { password: string; show?: boolean }) {
  const score = passwordScore(password);
  const missing = missingParts(password);
  return (
    <div className={`collapsible ${show && password ? 'open' : ''}`} aria-live="polite">
      <div>
        <div className={`strength score-${score}`}>
          <div className="strength-bars">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={i <= score ? 'on' : ''} />
            ))}
          </div>
          <span className="strength-label">{STRENGTH_LABELS[score]}</span>
        </div>
        <p className="strength-tip">{missing.length ? `Stronger with: ${missing.join(', ')}` : 'Great password!'}</p>
      </div>
    </div>
  );
}
