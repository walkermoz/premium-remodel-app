import { msaPermitChoices, type MsaPermitValue } from "@/lib/msa-permits";

export default function MsaPermitSelect({
  value,
  onChange,
  required = false,
}: {
  value: string;
  onChange: (value: MsaPermitValue) => void;
  required?: boolean;
}) {
  return (
    <select
      value={value}
      required={required}
      onChange={(event) => onChange(event.target.value as MsaPermitValue)}
    >
      {msaPermitChoices(value).map((choice) => (
        <option key={choice.label} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  );
}
