/**
 * Infer local display fields only from the current module's blueprint.
 * @param {string} targetName
 * @param {"intra-module-fk" | "cross-module-guid"} relationshipType
 * @param {{ name: string, properties?: { name: string, type?: string }[] }[]} [blueprintEntities]
 * @returns {string}
 */
export function inferDisplayField(targetName, relationshipType, blueprintEntities) {
  const found = relationshipType === "intra-module-fk"
    ? blueprintEntities?.find((entity) => entity.name === targetName)
    : undefined;
  if (found?.properties?.length) {
    const preferred = ["Name", "FullName", "Title", "Email", "Number", "Code", "Sku", "Subject"];
    for (const pref of preferred) {
      const match = found.properties.find((property) => property.name.toLowerCase() === pref.toLowerCase());
      if (match) return match.name;
    }
    const firstString = found.properties.find((property) => !property.type || property.type === "string");
    if (firstString) return firstString.name;
  }
  if (/user|employee|customer|contact/i.test(targetName)) return "Email";
  if (/invoice|order|ticket/i.test(targetName)) return "Number";
  return "Name";
}
