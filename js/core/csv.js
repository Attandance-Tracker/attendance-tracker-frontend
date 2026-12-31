export async function readCsvRows(file) {
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const records = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (quoted) {
            if (character === '"' && text[index + 1] === '"') {
                field += '"';
                index += 1;
            } else if (character === '"') {
                quoted = false;
            } else {
                field += character;
            }
        } else if (character === '"' && field.length === 0) {
            quoted = true;
        } else if (character === ",") {
            row.push(field.trim());
            field = "";
        } else if (character === "\n" || character === "\r") {
            if (character === "\r" && text[index + 1] === "\n") index += 1;
            row.push(field.trim());
            field = "";
            if (row.some(Boolean)) records.push(row);
            row = [];
        } else {
            field += character;
        }
    }
    row.push(field.trim());
    if (row.some(Boolean)) records.push(row);
    if (quoted) throw new Error("The CSV has an unclosed quoted field.");
    if (records.length < 2) throw new Error("The CSV needs a header row and at least one data row.");
    const headers = records.shift().map((header) => header.trim().toLowerCase().replace(/\s+/g, "_"));
    if (!headers.some(Boolean)) throw new Error("The CSV header row is empty.");
    return records.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] || ""])));
}
