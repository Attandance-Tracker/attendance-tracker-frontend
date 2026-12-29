// Prefer one large, centered face so classroom background faces do not block kiosk scans.
export function selectPrimaryFace(detections, frameWidth, frameHeight) {
    if (!Array.isArray(detections) || frameWidth <= 0 || frameHeight <= 0) return [];

    const candidates = detections
        .map((item) => {
            const box = item?.detection?.box;
            if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite)) return null;
            const centerX = (box.x + box.width / 2) / frameWidth;
            const centerY = (box.y + box.height / 2) / frameHeight;
            const width = box.width / frameWidth;
            const height = box.height / frameHeight;
            if (centerX < 0.22 || centerX > 0.78 || centerY < 0.12 || centerY > 0.88) return null;
            if (width < 0.11 || height < 0.16) return null;
            return { item, area: box.width * box.height };
        })
        .filter(Boolean)
        .sort((left, right) => right.area - left.area);

    if (!candidates.length) return [];
    if (candidates[1] && candidates[1].area >= candidates[0].area * 0.75) {
        return candidates.slice(0, 2).map(({ item }) => item);
    }
    return [candidates[0].item];
}
