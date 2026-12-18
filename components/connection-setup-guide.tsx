import { ArrowUpRight } from "lucide-react";

type Resource = { label: string; href: string };

export default function ConnectionSetupGuide({
  title,
  steps,
  resources = [],
  platform = false,
}: {
  title: string;
  steps: string[];
  resources?: Resource[];
  platform?: boolean;
}) {
  const instructions = (
    <>
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {resources.length > 0 && (
        <div className="connection-setup-resources">
          {resources.map((resource) => (
            <a
              key={resource.href}
              href={resource.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {resource.label} <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </>
  );
  return (
    <div className="connection-setup-guide">
      <div className="connection-setup-guide-heading">
        <strong>{title}</strong>
        {platform && <span>One-time platform setup</span>}
      </div>
      {platform ? (
        <>
          <p className="footnote">
            Your ServiceBuddy administrator needs to enable this connection.
            Once it is available, connect your account here.
          </p>
          <details className="connection-platform-instructions">
            <summary>Platform administrator instructions</summary>
            {instructions}
          </details>
        </>
      ) : (
        instructions
      )}
    </div>
  );
}
