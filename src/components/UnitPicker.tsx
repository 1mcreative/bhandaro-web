import { useState } from "react";
import { useTranslation } from "react-i18next";
import { UNITS } from "../units";
import { useUnit } from "./ui";

/** The common units, or any other typed by hand. */
export default function UnitPicker({ label, value, onChange }: { label: string; value: string; onChange: (unit: string) => void }) {
  const { t } = useTranslation();
  const unitLabel = useUnit();
  const [custom, setCustom] = useState(!(UNITS as readonly string[]).includes(value));
  return (
    <>
      <select aria-label={label} value={custom ? "__other__" : value} onChange={(e) => {
        const other = e.target.value === "__other__";
        setCustom(other);
        onChange(other ? "" : e.target.value);
      }}>
        {UNITS.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
        <option value="__other__">{t("units.other")}</option>
      </select>
      {custom && <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} required maxLength={16} />}
    </>
  );
}
