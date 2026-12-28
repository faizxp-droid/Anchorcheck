export function ComplianceRulesView() {
  const rules = [
    {
      number: '01',
      title: 'Parties / Consignee Compliance (UAE vs. Saudi Arabia POD)',
      requirement:
        'Evaluated strictly on the Port of Discharge (POD) — never confused with the Port of Transshipment (e.g., transshipment at King Abdullah City for a Jebel Ali POD).',
      notes:
        '• UAE POD (Jebel Ali, Dubai, Abu Dhabi, Khalifa, Sharjah, etc.): Carrier BL Consignee MUST be Kuehne + Nagel Dubai (KN Dubai / Kuehne + Nagel L.L.C., Dubai, UAE).\n• Saudi Arabia POD (Jeddah, Dammam, King Abdullah Port, Jubail, Yanbu, Riyadh, etc.): Carrier SWB Consignee MUST match the Consignee on the Blue Anchor Line BL.',
    },
    {
      number: '02',
      title: 'Container & Seal Numbers',
      requirement:
        'All container IDs and seal numbers must match between the Blue Anchor Line BL and Carrier BL.',
      notes:
        'Seal numbers are compared as unordered sets per container so reversed seal ordering (e.g., "10601270 37121" vs "37121 10601270") is correctly recognized as a match.',
    },
    {
      number: '03',
      title: 'Gross Weight Match',
      requirement:
        'Total gross weight in kilograms must match within a 0.01 kg rounding tolerance between both documents.',
      notes:
        'European comma decimals (e.g., 5221,170 on BAL BL) and international dot decimals (e.g., 5,221.170 kgs on Carrier BL) are automatically normalized before comparison.',
    },
    {
      number: '04',
      title: 'Volume / Measurement Match',
      requirement:
        'Total cargo volume in cubic meters (CBM / cu. m.) must match within a 0.005 CBM tolerance.',
      notes:
        'Comma and dot decimal formats (e.g., 54,568 vs 54.568 cu. m.) are normalized so formatting differences never create false discrepancies.',
    },
    {
      number: '05',
      title: 'Package Count Match',
      requirement:
        'Total cargo package / piece / case count must match across both the Blue Anchor Line BL and the Carrier BL.',
      notes:
        'Cargo descriptions, commodity wording, HS codes, order references, and load references are intentionally excluded from comparison.',
    },
    {
      number: '06',
      title: 'Carrier BL Type (SWB or Telex Release Only)',
      requirement:
        'The Carrier BL must be issued as a Sea Waybill (SWB / Non-Negotiable Waybill) or a Telex Release / Surrendered BL.',
      notes:
        'Any Negotiable Original Bill of Lading (OBL, e.g. "3/3 Originals" or requiring surrender of an endorsed original) triggers an immediate FAIL verdict.',
    },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-w-4xl">
      <div className="p-6 space-y-1">
        <h2 className="text-base font-semibold text-[#0F172A]">
          Active Bill of Lading Verification Rules
        </h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          Multi-document uploads are paired automatically by their shared 7-digit tracking number
          in the filename, and every document pair is audited strictly against these six rules
          (cargo descriptions and references are excluded).
        </p>
      </div>

      {rules.map((rule) => (
        <div key={rule.number} className="p-6 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4 space-y-1">
            <span className="text-xs font-mono tabular-nums text-[#0F4C81] font-semibold">
              Rule {rule.number}
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">{rule.title}</h3>
          </div>
          <div className="md:col-span-8 space-y-2">
            <p className="text-sm text-slate-700 leading-relaxed">{rule.requirement}</p>
            <p className="text-xs text-slate-500 whitespace-pre-line leading-relaxed">
              {rule.notes}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
