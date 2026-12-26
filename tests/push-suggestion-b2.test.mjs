import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const loadTs = require("./load-typescript.cjs");

function makeLiveSnapshot(overrides = {}) {
  return {
    id: "apt_live_01",
    exists: true,
    publicNumber: 1205,
    title: "Căn hộ dịch vụ Cầu Giấy",
    rawTitle: "Ngõ 68 Cầu Giấy",
    district: "Cầu Giấy",
    address: "Số 15 Ngách 22 Ngõ 68 Cầu Giấy, Cầu Giấy",
    sourceCode: "TP-6801",
    landlordPhoneNumber: "0912345678",
    commission: "50%",
    category: "serviced_apartment",
    roomType: "studio",
    area: 35,
    price: 7.5,
    status: "available",
    isFeatured: true,
    tags: ["elevator", "washing_machine_shared"],
    details:
      "Phòng studio thoáng sáng, thang máy, máy giặt chung, full đồ cơ bản giường tủ điều hòa nóng lạnh. Điện 3.800đ/số, nước 100k/người, mạng 100k/phòng, dịch vụ 150k/người, để xe miễn phí. Cọc 1 đóng 1, hợp đồng tối thiểu 6 tháng.",
    electricityFee: "3.800đ/số",
    waterFee: "100.000đ/người",
    internetFee: "100.000đ/phòng",
    serviceFees: "Dịch vụ 150.000đ/người, Gửi xe: Miễn phí",
    deposit: "1 tháng",
    minimumLease: "6 tháng",
    aiContent: {
      seoTitle: "Cho thuê căn hộ Studio thoáng sáng tại Quận Cầu Giấy",
      seoDescription: "Căn hộ Studio 35m² đủ nội thất tại Quận Cầu Giấy.",
      description: "Không gian Studio 35m² gọn gàng tại Quận Cầu Giấy.",
      highlights: ["Diện tích 35m²", "Có thang máy"],
      en: {
        seoTitle: "Bright Studio Serviced Apartment for Rent in Cau Giay",
        seoDescription: "35sqm Studio apartment with elevator in Cau Giay.",
        description: "Cozy 35sqm Studio apartment located in Cau Giay District.",
        highlights: ["35sqm floor area", "Elevator access"],
      },
    },
    hasLegacyRootSeo: false,
    hasManualGeo: true,
    ...overrides,
  };
}

function makePushDraft(overrides = {}) {
  const aptOverrides = overrides.apartment || {};
  return {
    id: overrides.id || "draft_push_01",
    dedupeKey: "dk_push_01",
    sourceApp: "tp_source",
    entryType: "push_suggestion",
    syncBatchId: "batch_20261227",
    sourcePostedAt: "09:15 27/12/2026",
    cardSummary: "Gợi ý Push Cầu Giấy",
    rawText:
      overrides.rawText ??
      "🔥🔥 CẬP NHẬT BÁO TRỐNG NGÀY 27/12/2026 ✨\nMã bài đăng: #POST-99812\nPhòng studio thoáng sáng, thang máy, máy giặt chung, full đồ cơ bản giường tủ điều hòa nóng lạnh.\nĐiện 3.8k/số, nước 100k/người, mạng 100k/phòng, dịch vụ 150k/người, gửi xe free.\nCọc 1 đóng 1, HĐ tối thiểu 6 tháng.",
    expectedMediaCount: 6,
    downloadedImageCount: 6,
    uploadedImageCount: 0,
    skippedVideoCount: 0,
    truncatedImageCount: 0,
    storagePaths: [],
    imageMatchCount: 6,
    imageMatchReasons: ["Trùng 6/6 ảnh pHash"],
    matchedLiveApartmentId: overrides.matchedLiveApartmentId || "apt_live_01",
    duplicateWarnings:
      overrides.duplicateWarnings || [
        {
          id: "apt_live_01",
          publicNumber: 1205,
          sourceCode: "TP-6801",
          title: "Căn hộ dịch vụ Cầu Giấy",
          price: 7.5,
          area: 35,
          roomType: "studio",
          landlordPhoneNumber: "0912345678",
          imageMatchCount: 6,
          source: "tool_image",
          confidence: "high",
          reason: "Trùng 6 ảnh",
        },
      ],
    apartment: {
      title: "Ngõ 68 Cầu Giấy",
      sourceCode: "TP-6801",
      roomName: "P302",
      category: "serviced_apartment",
      roomType: "studio",
      district: "Cầu Giấy",
      area: 35,
      price: 7.5,
      commission: "50%",
      details:
        "🔥🔥 CẬP NHẬT BÁO TRỐNG NGÀY 27/12/2026 ✨\nPhòng studio thoáng sáng, thang máy, máy giặt chung, full đồ cơ bản giường tủ điều hòa nóng lạnh. Điện 3.800đ/số, nước 100k/người, mạng 100k/phòng, dịch vụ 150k/người, để xe miễn phí. Cọc 1 đóng 1, hợp đồng tối thiểu 6 tháng.",
      address: "Số 15 Ngách 22 Ngõ 68 Cầu Giấy, Cầu Giấy",
      landlordPhoneNumber: "0912345678",
      status: "available",
      tags: ["elevator", "washing_machine_shared"],
      imageUrls: [],
      serviceFees: "150.000đ/người",
      electricityFee: "3.800đ/số",
      waterFee: "100.000đ/người",
      internetFee: "100.000đ/phòng",
      deposit: "1 tháng",
      minimumLease: "6 tháng",
      availabilityCheckedAt: "2026-12-27",
      ...aptOverrides,
    },
    reviewStatus: "pending",
    createdAt: "2026-12-27T02:00:00.000Z",
    updatedAt: "2026-12-27T02:00:00.000Z",
  };
}

test("B2.1: Separates trivial formatting/emoji/daily-vacancy noise from substantive price/fee/spec/policy changes", () => {
  const diffMod = loadTs("src/lib/push-suggestion-diff.ts");
  const inboxMod = loadTs("src/lib/draft-inbox.ts");

  const live = makeLiveSnapshot();
  const liveMap = new Map([[live.id, live]]);

  // 1. Trivial changes ONLY (emojis, uppercase, extra newlines, daily vacancy date line, minor post code)
  const trivialDraft = makePushDraft({
    id: "draft_trivial",
    rawText:
      "💥💥 BÁO TRỐNG HÔM NAY 27/12/2026 - CÒN PHÒNG TRỐNG Ở NGAY ✨✨\n" +
      "Mã bài nguồn: Post_ID_77219\n\n" +
      "PHÒNG STUDIO THOÁNG SÁNG, thang máy, máy giặt chung, full đồ cơ bản giường tủ điều hòa nóng lạnh!!\n" +
      "⚡ Điện 3.800đ/số | 💧 Nước 100.000đ/người | 🌐 Mạng 100.000đ/phòng | Dịch vụ 150.000đ/người, Gửi xe: Miễn phí.\n" +
      "Cọc 1 đóng 1 - Hợp đồng tối thiểu 6 tháng.",
    apartment: {
      details:
        "💥💥 BÁO TRỐNG HÔM NAY 27/12/2026 - CÒN PHÒNG TRỐNG Ở NGAY ✨✨\n" +
        "PHÒNG STUDIO THOÁNG SÁNG, thang máy, máy giặt chung, full đồ cơ bản giường tủ điều hòa nóng lạnh!!\n" +
        "Điện 3.800đ/số, nước 100.000đ/người, mạng 100.000đ/phòng, dịch vụ 150.000đ/người, gửi xe miễn phí. Cọc 1 đóng 1, hợp đồng tối thiểu 6 tháng.",
    },
  });

  const trivialAnalysis = diffMod.analyzePushSuggestionItem(trivialDraft, liveMap);
  assert.equal(trivialAnalysis.hasSubstantiveDiff, false);
  assert.equal(trivialAnalysis.isCleanForQuickPush, true);
  assert.equal(trivialAnalysis.diffs.length, 0);

  // 2. Substantive changes (price, area, roomType, fees, deposit/lease, private washer + balcony, PCCC, pet/foreigner/owner/curfew/EV policies)
  const substantiveDraft = makePushDraft({
    id: "draft_substantive",
    rawText:
      "Căn 1N1K rộng 45m2 ban công thoáng mát, máy giặt riêng trong phòng, thang máy, PCCC đạt chuẩn có lối thoát hiểm. " +
      "Cho nuôi pet nhỏ, nhận khách nước ngoài, ở chung chủ tầng 1, đóng cửa 23h30, có chỗ sạc xe điện. " +
      "Giá mới 8.8tr/tháng. Điện 4.000đ/số, nước 120k/người, mạng miễn phí, dịch vụ 200k/phòng, gửi xe 150k/xe. Cọc 2 đóng 3, hợp đồng 12 tháng.",
    apartment: {
      price: 8.8,
      area: 45,
      roomType: "1n1k",
      electricityFee: "4.000đ/số",
      waterFee: "120.000đ/người",
      internetFee: "Miễn phí",
      serviceFees: "Dịch vụ 200.000đ/phòng, gửi xe 150.000đ/xe",
      deposit: "2 tháng",
      minimumLease: "12 tháng",
      tags: ["elevator", "balcony", "washing_machine_private", "pet_friendly"],
      details:
        "Căn 1N1K rộng 45m2 ban công thoáng mát, máy giặt riêng trong phòng, thang máy, PCCC đạt chuẩn có lối thoát hiểm. " +
        "Cho nuôi pet nhỏ, nhận khách nước ngoài, ở chung chủ tầng 1, đóng cửa 23h30, có chỗ sạc xe điện. " +
        "Điện 4.000đ/số, nước 120k/người, mạng miễn phí, dịch vụ 200k/phòng, gửi xe 150k/xe. Cọc 2 đóng 3, hợp đồng 12 tháng.",
    },
  });

  const subAnalysis = diffMod.analyzePushSuggestionItem(substantiveDraft, liveMap);
  assert.equal(subAnalysis.hasSubstantiveDiff, true);
  assert.equal(subAnalysis.isCleanForQuickPush, false);
  const diffKeys = new Set(subAnalysis.diffs.map((d) => d.key));
  for (const expectedKey of [
    "price",
    "area",
    "roomType",
    "electricityFee",
    "waterFee",
    "internetFee",
    "deposit",
    "minimumLease",
    "amenities",
    "fireSafety",
    "petPolicy",
    "foreignerPolicy",
    "ownerPolicy",
    "curfewPolicy",
    "evPolicy",
  ]) {
    assert.ok(
      diffKeys.has(expectedKey),
      `Expected substantive diff to detect "${expectedKey}", got: ${Array.from(diffKeys).join(", ")}`,
    );
  }

  // 3. computeDraftCleanPushSummary separates cleanMatches vs substantiveDiffMatches accurately
  const summary = inboxMod.computeDraftCleanPushSummary(
    [trivialDraft, substantiveDraft],
    liveMap,
  );
  assert.equal(summary.cleanMatches.length, 1);
  assert.equal(summary.cleanMatches[0].draftId, "draft_trivial");
  assert.equal(summary.substantiveDiffMatches.length, 1);
  assert.equal(summary.substantiveDiffMatches[0].draftId, "draft_substantive");
  assert.equal(summary.substantiveDiffCount, 1);
});

test("B2.2 & B2.3: POST /api/draft-inbox/apply-push-updates guards manual SEO, updates & regenerates sanitized VI+EN SEO, preserves geo/contacts/address/codes/images, and patches RAM without warehouse scans", async () => {
  // In-memory mock Firestore store (0 real DB reads/writes, 0 collection scans)
  const docs = new Map();
  let collectionScanCalls = 0;
  let aiBatchCalls = 0;
  const patchedApartmentsCalls = [];
  const baseSnapshotPatchedIds = [];
  const revalidatedCalls = [];

  const initialGeo = {
    lat: 21.033889,
    lng: 105.798111,
    source: "manual",
    accuracy: "rooftop",
    updatedBy: "admin_pin",
  };
  const initialImages = [
    "https://storage.example.com/apartments/live_1.jpg",
    "https://storage.example.com/apartments/live_2.jpg",
  ];
  const initialLandlordContacts = [
    { name: "Cô Lan Chủ Nhà", phone: "0912345678", note: "Chính chủ" },
  ];

  function seedLiveAndDraft({
    aptId,
    draftId,
    manuallyEdited = false,
    seoSource,
    draftPrice = 9.0,
    draftRawText,
  }) {
    docs.set(`apartments/${aptId}`, {
      publicNumber: 1205,
      title: "Căn hộ dịch vụ tại Quận Cầu Giấy",
      district: "Cầu Giấy",
      category: "condo",
      isFeatured: true,
      roomType: "studio",
      area: 35,
      price: 7.5,
      status: "upcoming",
      tags: ["elevator"],
      imageUrls: [...initialImages],
      geo: { ...initialGeo },
      landlordContacts: [...initialLandlordContacts],
      electricityFee: "3.800đ/số",
      waterFee: "100.000đ/người",
      internetFee: "100.000đ/phòng",
      serviceFees: "150.000đ/người",
      deposit: "1 tháng",
      minimumLease: "6 tháng",
      details: "",
      aiContent: {
        seoTitle: "Tiêu đề SEO cũ",
        seoDescription: "Mô tả ngắn cũ",
        description: "Nội dung SEO tiếng Việt cũ cần bảo vệ nếu sửa tay.",
        highlights: ["Điểm nổi bật cũ"],
        ...(seoSource ? { seoSource } : {}),
        ...(manuallyEdited
          ? { manuallyEdited: true, manuallyEditedAt: "2026-12-20T00:00:00.000Z" }
          : {}),
        en: {
          seoTitle: "Existing English SEO Title",
          seoDescription: "Existing English Meta",
          description: "Existing English description.",
          highlights: ["Existing EN highlight"],
        },
      },
    });
    docs.set(`apartments/${aptId}/private/contact`, {
      address: "Số 15 Ngách 22 Ngõ 68 Cầu Giấy, Phường Quan Hoa, Cầu Giấy",
      landlordPhoneNumber: "0912345678",
      landlordContacts: [...initialLandlordContacts],
    });
    docs.set(`apartments/${aptId}/private/staff`, {
      sourceCode: "TP-6801",
      rawTitle: "Số 15 Ngách 22 Ngõ 68 Cầu Giấy",
      commission: "50%",
      details:
        "Phòng studio 35m2 thang máy. Điện 3.800đ/số, nước 100k/người, mạng 100k/phòng, dịch vụ 150k/người. Cọc 1 đóng 1, HĐ 6 tháng.",
    });
    docs.set(
      `apartment_draft_inbox/${draftId}`,
      makePushDraft({
        id: draftId,
        matchedLiveApartmentId: aptId,
        rawText:
          draftRawText ||
          "Căn 1N1K 46m2 ban công rộng, máy giặt riêng, thang máy. Giá 9tr. Điện 4.000đ/số, nước 100k/người, mạng miễn phí, dịch vụ 200k/phòng. Cọc 1 đóng 1, HĐ 12 tháng.",
        apartment: {
          price: draftPrice,
          area: 46,
          roomType: "1n1k",
          address: "Số 999 Đường Giả Giả, Cầu Giấy",
          landlordPhoneNumber: "0999888777",
          sourceCode: "TP-NEW-IGNORED",
          category: "office",
          imageUrls: ["https://storage.example.com/draft_should_not_overwrite.jpg"],
          electricityFee: "4.000đ/số",
          waterFee: "100.000đ/người",
          internetFee: "Miễn phí",
          serviceFees: "200.000đ/phòng",
          deposit: "1 tháng",
          minimumLease: "12 tháng",
          tags: ["elevator", "balcony", "washing_machine_private"],
          details:
            "Căn 1N1K 46m2 ban công rộng, máy giặt riêng, thang máy. Điện 4.000đ/số, nước 100k/người, mạng miễn phí, dịch vụ 200k/phòng. Cọc 1 đóng 1, HĐ 12 tháng.",
        },
      }),
    );
  }

  const mockAdminDb = {
    collection() {
      collectionScanCalls += 1;
      throw new Error("Collection scan is strictly forbidden in B2 apply-push-updates!");
    },
    doc(docPath) {
      return { path: docPath, id: docPath.split("/").pop() };
    },
    async getAll(...refs) {
      return refs.map((ref) => {
        const stored = docs.get(ref.path);
        return {
          id: ref.id,
          exists: Boolean(stored),
          data: () => (stored ? structuredClone(stored) : undefined),
        };
      });
    },
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push({ type: "update", path: ref.path, patch });
        },
        set(ref, payload, options) {
          ops.push({ type: "set", path: ref.path, payload, options });
        },
        async commit() {
          for (const op of ops) {
            const cur = docs.get(op.path) || {};
            if (op.type === "update" || op.options?.merge) {
              docs.set(op.path, { ...cur, ...op.patch, ...op.payload });
            } else {
              docs.set(op.path, { ...op.payload });
            }
          }
        },
      };
    },
  };

  const routeMod = loadTs(
    "src/app/api/draft-inbox/apply-push-updates/route.ts",
    {
      "@/firebase/admin-init": { adminDb: mockAdminDb },
      "@/lib/draft-inbox-server": {
        async requireDraftAdmin() {
          return { actor: { uid: "admin_01", displayName: "Quản trị viên" } };
        },
      },
      "@/ai/flows/generate-listing-summary": {
        async generateListingSummariesBatch(items, options) {
          aiBatchCalls += 1;
          assert.equal(options?.mode, "both");
          assert.equal(options?.useCache, true);
          const results = {};
          for (const item of items) {
            // Deliberately inject sensitive exact address, phone, commission & duplicate district to verify post-sanitization!
            results[item.id] = {
              seoTitle: `Căn hộ 1N1K Số 15 Ngách 22 Ngõ 68 Cầu Giấy tại Quận Cầu Giấy - Quận Cầu Giấy`,
              seoDescription: `Giá ${item.price}tr diện tích ${item.area}m2 tại Số 15 Ngách 22 Ngõ 68 Cầu Giấy. Liên hệ 0988777666 HH 50%.`,
              description: `Căn hộ 1N1K ${item.area}m² giá ${item.price} triệu/tháng tại Số 15 Ngách 22 Ngõ 68 Cầu Giấy.\nLiên hệ Zalo 0988777666, hoa hồng 50%. Ban công thoáng, máy giặt riêng.`,
              highlights: [
                `Diện tích ${item.area}m², có ban công`,
                "Máy giặt riêng trong phòng",
                "Tại Số 15 Ngách 22 Ngõ 68 Cầu Giấy",
              ],
              en: {
                seoTitle: `46sqm 1BR Apartment at Số 15 Ngách 22 Ngõ 68 Cầu Giấy in Quận Cầu Giấy`,
                seoDescription: `Rent ${item.price}M VND at Số 15 Ngách 22 Ngõ 68 Cầu Giấy. Call 0988777666.`,
                description: `Spacious ${item.area}sqm 1-bedroom apartment priced at ${item.price}M VND/month near Số 15 Ngách 22 Ngõ 68 Cầu Giấy. Contact 0988777666.`,
                highlights: [
                  `${item.area}sqm with private balcony`,
                  "In-unit private washing machine",
                ],
              },
            };
          }
          return { results, errors: {} };
        },
      },
      "@/lib/apartment-snapshot": {
        patchCachedApartments(items, meta) {
          patchedApartmentsCalls.push({ items, meta });
        },
        patchBaseSnapshotRecordInPlace(id) {
          baseSnapshotPatchedIds.push(id);
        },
      },
      "@/lib/apartment-cache": {
        async revalidateApartmentListings(ids, opts) {
          revalidatedCalls.push({ ids, opts });
        },
      },
      "@/lib/draft-inbox-cache": {
        patchDraftInboxCacheItem() {},
      },
      "@/lib/push-suggestion-server": {
        patchPushLiveComparisonCache() {},
      },
      "@/lib/duplicate-candidates-cache": {
        toDuplicateLiteCandidate(id, d) {
          return { id, ...d };
        },
        upsertDuplicateCandidateInCache() {},
      },
    },
  );

  function makeJsonRequest(body) {
    return {
      async json() {
        return body;
      },
    };
  }

  // Case A: Manually edited SEO MUST be blocked unless allowOverwriteManualSeo === true
  seedLiveAndDraft({
    aptId: "apt_manual_seo",
    draftId: "draft_manual_seo",
    manuallyEdited: true,
    seoSource: "manual",
  });

  const blockedRes = await routeMod.POST(
    makeJsonRequest({
      actionMode: "update_seo_push",
      allowOverwriteManualSeo: false,
      items: [
        {
          draftId: "draft_manual_seo",
          apartmentId: "apt_manual_seo",
          publicNumber: 1205,
        },
      ],
    }),
  );
  const blockedData = await blockedRes.json();
  assert.equal(blockedData.updatedApartmentIds.length, 0);
  assert.equal(blockedData.failedItems.length, 1);
  assert.equal(blockedData.failedItems[0].code, "MANUAL_SEO_CONFIRM_REQUIRED");
  assert.equal(aiBatchCalls, 0);
  assert.equal(
    docs.get("apartments/apt_manual_seo").aiContent.seoTitle,
    "Tiêu đề SEO cũ",
    "Manual SEO must remain 100% untouched when confirmation is not granted",
  );

  // Case B: Option 1 (update_seo_push) with confirmation updates substantive data, generates sanitized VI + EN SEO, pushes to top, and protects geo/contacts/address/codes/images
  const okSeoRes = await routeMod.POST(
    makeJsonRequest({
      actionMode: "update_seo_push",
      allowOverwriteManualSeo: true,
      items: [
        {
          draftId: "draft_manual_seo",
          apartmentId: "apt_manual_seo",
          publicNumber: 1205,
        },
      ],
    }),
  );
  const okSeoData = await okSeoRes.json();
  assert.equal(okSeoData.ok, true);
  assert.deepEqual(okSeoData.updatedApartmentIds, ["apt_manual_seo"]);
  assert.deepEqual(okSeoData.pushedApartmentIds, ["apt_manual_seo"]);
  assert.equal(aiBatchCalls, 1);

  const updatedRoot = docs.get("apartments/apt_manual_seo");
  const updatedContact = docs.get("apartments/apt_manual_seo/private/contact");
  const updatedStaff = docs.get("apartments/apt_manual_seo/private/staff");
  const resolvedDraft = docs.get("apartment_draft_inbox/draft_manual_seo");

  // Substantive fields updated
  assert.equal(updatedRoot.price, 9.0);
  assert.equal(updatedRoot.area, 46);
  assert.equal(updatedRoot.roomType, "1n1k");
  assert.equal(updatedRoot.internetFee, "Miễn phí");
  assert.equal(updatedRoot.minimumLease, "12 tháng");
  assert.equal(updatedRoot.status, "available");
  assert.equal(resolvedDraft.reviewStatus, "published");

  // Bilingual VI + EN SEO generated & strictly sanitized of exact house/alley address, phone, commission, and duplicate district
  assert.ok(updatedRoot.aiContent?.seoTitle, "VI seoTitle generated");
  assert.ok(updatedRoot.aiContent?.en?.seoTitle, "EN seoTitle generated");
  assert.equal(updatedRoot.aiContent.seoSource, "ai");
  assert.equal(updatedRoot.aiContent.manuallyEdited, false);

  const combinedPublicSeo = JSON.stringify(updatedRoot.aiContent);
  assert.ok(
    !/0988777666/.test(combinedPublicSeo),
    `Leaked phone in bilingual SEO: ${combinedPublicSeo}`,
  );
  assert.ok(
    !/Ngách\s*22/i.test(combinedPublicSeo) && !/Số\s*15/i.test(combinedPublicSeo),
    `Leaked exact house/alley address in bilingual SEO: ${combinedPublicSeo}`,
  );
  const districtOccurrencesVi = (
    updatedRoot.aiContent.seoTitle.match(/Cầu Giấy/gi) || []
  ).length;
  assert.ok(
    districtOccurrencesVi <= 1,
    `Expected no repeated district in VI seoTitle, got: ${updatedRoot.aiContent.seoTitle}`,
  );

  // Protected fields MUST remain 100% intact
  assert.deepEqual(updatedRoot.geo, initialGeo, "Manual geo pin must never be overwritten");
  assert.deepEqual(updatedRoot.imageUrls, initialImages, "Live imageUrls must never be overwritten");
  assert.equal(updatedRoot.publicNumber, 1205, "HR publicNumber must be preserved");
  assert.equal(updatedRoot.category, "condo", "Category must be preserved");
  assert.equal(updatedRoot.isFeatured, true, "isFeatured must be preserved");
  assert.equal(
    updatedContact.address,
    "Số 15 Ngách 22 Ngõ 68 Cầu Giấy, Phường Quan Hoa, Cầu Giấy",
    "Exact private contact address must never be overwritten",
  );
  assert.equal(
    updatedContact.landlordPhoneNumber,
    "0912345678",
    "Real landlord phone must never be overwritten by push update",
  );
  assert.deepEqual(
    updatedContact.landlordContacts,
    initialLandlordContacts,
    "landlordContacts must be preserved",
  );
  assert.equal(updatedStaff.sourceCode, "TP-6801", "sourceCode must be preserved");

  // Case C: Option 2 (update_keep_seo) updates price/content while keeping old VI+EN SEO intact & 0 AI calls
  seedLiveAndDraft({
    aptId: "apt_keep_seo",
    draftId: "draft_keep_seo",
    manuallyEdited: true,
    seoSource: "manual",
    draftPrice: 8.4,
  });
  const aiCallsBeforeKeep = aiBatchCalls;
  const keepSeoRes = await routeMod.POST(
    makeJsonRequest({
      actionMode: "update_keep_seo",
      pushIfAvailable: false,
      items: [{ draftId: "draft_keep_seo", apartmentId: "apt_keep_seo" }],
    }),
  );
  const keepSeoData = await keepSeoRes.json();
  assert.equal(keepSeoData.ok, true);
  assert.equal(aiBatchCalls, aiCallsBeforeKeep, "update_keep_seo must not call AI");
  assert.equal(docs.get("apartments/apt_keep_seo").price, 8.4);
  assert.equal(
    docs.get("apartments/apt_keep_seo").aiContent.seoTitle,
    "Tiêu đề SEO cũ",
  );
  assert.equal(
    docs.get("apartments/apt_keep_seo").aiContent.en.seoTitle,
    "Existing English SEO Title",
  );
  assert.equal(
    docs.get("apartments/apt_keep_seo").status,
    "upcoming",
    "When pushIfAvailable is false on update_keep_seo, status is not forced to available",
  );

  // Case D: Option 3 (push_only) refreshes & pushes without touching price or SEO
  seedLiveAndDraft({
    aptId: "apt_push_only",
    draftId: "draft_push_only",
    draftPrice: 9.9,
  });
  const pushOnlyRes = await routeMod.POST(
    makeJsonRequest({
      actionMode: "push_only",
      items: [{ draftId: "draft_push_only", apartmentId: "apt_push_only" }],
    }),
  );
  const pushOnlyData = await pushOnlyRes.json();
  assert.equal(pushOnlyData.ok, true);
  assert.equal(docs.get("apartments/apt_push_only").status, "available");
  assert.equal(
    docs.get("apartments/apt_push_only").price,
    7.5,
    "push_only must keep existing live price untouched",
  );
  assert.equal(
    docs.get("apartments/apt_push_only").aiContent.seoTitle,
    "Tiêu đề SEO cũ",
  );

  // Zero warehouse scans & scoped RAM patches verified
  assert.equal(collectionScanCalls, 0, "Must perform 0 full collection scans");
  assert.equal(patchedApartmentsCalls.length, 3);
  assert.deepEqual(baseSnapshotPatchedIds, [
    "apt_manual_seo",
    "apt_keep_seo",
    "apt_push_only",
  ]);
  for (const rev of revalidatedCalls) {
    assert.equal(rev.opts?.ramPatched, true);
  }
});
