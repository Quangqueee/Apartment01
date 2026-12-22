import { isValidHanoiCoords } from "./hanoi-geo";

export type ParseGoogleMapsCoordsResult =
  | { ok: true; lat: number; lng: number }
  | { ok: false; error: string };

const SHORT_LINK_PATTERN = /(?:^|https?:\/\/)(?:maps\.app\.goo\.gl|goo\.gl\/maps)\b/i;
const PLACE_PIN_PATTERN = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g;
const AT_COORDS_PATTERN = /@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/;
const QUERY_COORDS_PATTERN =
  /[?&](?:q|query|ll|center|destination)=\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/i;
const PLAIN_COORDS_PATTERN =
  /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,;\s]+\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function finalizeCoords(latRaw: string, lngRaw: string): ParseGoogleMapsCoordsResult {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      ok: false,
      error:
        'Không nhận diện được tọa độ. Hãy dán dạng "21.03582, 105.81423" hoặc link Google Maps đầy đủ.',
    };
  }
  if (!isValidHanoiCoords(lat, lng)) {
    return {
      ok: false,
      error:
        "Tọa độ nằm ngoài phạm vi Hà Nội hợp lệ (vĩ độ 20.8–21.35, kinh độ 105.5–106.1).",
    };
  }
  return {
    ok: true,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

/**
 * Parse tọa độ từ chuỗi copy trực tiếp hoặc link Google Maps (0 tốn API ngoài).
 * Thứ tự ưu tiên: !3d<lat>!4d<lng> (ghim chính xác) -> @lat,lng -> query param -> tọa độ thuần.
 */
export function parseGoogleMapsCoords(
  rawInput: string,
): ParseGoogleMapsCoordsResult {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Vui lòng dán tọa độ hoặc link Google Maps.",
    };
  }

  if (SHORT_LINK_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error:
        "Link rút gọn (maps.app.goo.gl) không chứa tọa độ trực tiếp. Hãy mở link trên Google Maps, chuột phải vào vị trí ghim rồi copy số tọa độ.",
    };
  }

  const decoded = safeDecode(trimmed);

  // 1. !3d<lat>!4d<lng> — lấy match cuối cùng (ghim chính xác trên Google Maps place URL)
  let lastPinMatch: RegExpExecArray | null = null;
  PLACE_PIN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PLACE_PIN_PATTERN.exec(decoded)) !== null) {
    lastPinMatch = match;
  }
  if (lastPinMatch) {
    return finalizeCoords(lastPinMatch[1], lastPinMatch[2]);
  }

  // 2. @lat,lng
  const atMatch = AT_COORDS_PATTERN.exec(decoded);
  if (atMatch) {
    return finalizeCoords(atMatch[1], atMatch[2]);
  }

  // 3. Query params: ?q=lat,lng | &ll=lat,lng | &query= | &center= | &destination=
  const decodedPlus = decoded.replace(/\+/g, " ");
  const queryMatch = QUERY_COORDS_PATTERN.exec(decodedPlus);
  if (queryMatch) {
    return finalizeCoords(queryMatch[1], queryMatch[2]);
  }

  // 4. Plain coords: "21.03582, 105.81423" / "21.03582 105.81423" / "21.03582; 105.81423"
  const plainMatch = PLAIN_COORDS_PATTERN.exec(trimmed);
  if (plainMatch) {
    return finalizeCoords(plainMatch[1], plainMatch[2]);
  }

  return {
    ok: false,
    error:
      'Không nhận diện được tọa độ. Hãy dán dạng "21.03582, 105.81423" hoặc link Google Maps đầy đủ.',
  };
}
