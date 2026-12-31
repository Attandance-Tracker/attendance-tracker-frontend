import { apiRequest } from "./api.js";

const MAX_EDGE = 256;
const MAX_BYTES = 50 * 1024;
const photoUrls = new Map();
const avatarGenerations = new WeakMap();

export function getStudentInitials(name = "") {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function bytesToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
}

export async function createStudentPhotoThumbnail(source) {
    const width = Number(source?.videoWidth || source?.naturalWidth || source?.width);
    const height = Number(source?.videoHeight || source?.naturalHeight || source?.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
        throw new Error("The selected image has no readable pixels.");
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
    const edgeScales = [1, 0.875, 0.75];
    for (const edgeScale of edgeScales) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale * edgeScale));
        canvas.height = Math.max(1, Math.round(height * scale * edgeScale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("The browser could not prepare the student display photo.");
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        for (const quality of qualities) {
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
            if (blob?.type === "image/jpeg" && blob.size > 0 && blob.size <= MAX_BYTES) {
                return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
            }
        }
    }
    throw new Error("The photo could not be resized below 50 KB. Choose a simpler or smaller image.");
}

export async function loadStudentPhotoUrl(studentId) {
    const key = String(studentId || "");
    if (!key) return null;
    if (photoUrls.has(key)) return photoUrls.get(key);
    const request = apiRequest(`/students/${encodeURIComponent(key)}/photo`)
        .then((response) => {
            const photo = response.data;
            if (photo?.mime_type !== "image/jpeg" || typeof photo.photo_base64 !== "string") return null;
            const binary = atob(photo.photo_base64);
            const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
            return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        })
        .catch(() => null);
    photoUrls.set(key, request);
    return request;
}

export function hydrateStudentAvatar(element, student, fallbackText) {
    if (!element) return;
    const generation = (avatarGenerations.get(element) || 0) + 1;
    avatarGenerations.set(element, generation);
    element.replaceChildren();
    element.textContent = fallbackText || "?";
    if (!student?.has_photo || !student.id) return;
    loadStudentPhotoUrl(student.id).then((url) => {
        if (!url || !element.isConnected || avatarGenerations.get(element) !== generation) return;
        const image = new Image();
        image.className = "student-photo-image";
        image.alt = "";
        image.onerror = () => {
            if (avatarGenerations.get(element) === generation) {
                image.remove();
                element.textContent = fallbackText || "?";
            }
        };
        image.onload = () => {
            if (element.isConnected && avatarGenerations.get(element) === generation) element.replaceChildren(image);
        };
        image.src = url;
    });
}

export function hydrateStudentPhoto(image, student, fallback = null, fallbackText = "?") {
    if (!image) return;
    const generation = (avatarGenerations.get(image) || 0) + 1;
    avatarGenerations.set(image, generation);
    image.hidden = true;
    image.removeAttribute("src");
    if (fallback) {
        fallback.hidden = false;
        fallback.textContent = fallbackText || "?";
    }
    if (!student?.has_photo || !student.id) return;
    loadStudentPhotoUrl(student.id).then((url) => {
        if (!url || !image.isConnected || avatarGenerations.get(image) !== generation) return;
        image.onerror = () => {
            if (avatarGenerations.get(image) === generation) {
                image.hidden = true;
                image.removeAttribute("src");
                if (fallback) fallback.hidden = false;
            }
        };
        image.onload = () => {
            if (avatarGenerations.get(image) === generation) {
                image.hidden = false;
                if (fallback) fallback.hidden = true;
            }
        };
        image.src = url;
    });
}

export function invalidateStudentPhoto(studentId) {
    const key = String(studentId || "");
    const pending = photoUrls.get(key);
    photoUrls.delete(key);
    if (pending) Promise.resolve(pending).then((url) => {
        if (url) URL.revokeObjectURL(url);
    });
}
