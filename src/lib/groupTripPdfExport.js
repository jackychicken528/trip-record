import { t, categoryLabel, getLocale } from './i18n.js';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { formatDuration, formatFare, getCategoryColor, isSpecialCategory, isAccommodationCategory } from './tripHelpers.js';

const PDF_MARGIN_MM = 8;
const MIN_LANDSCAPE_WIDTH_MM = 297;
const LANDSCAPE_HEIGHT_MM = 210;
const PX_TO_MM = 0.264583;
const CAPTURE_SCALE = 2;
const ITINERARY_HEADERS = ['項目', '航班/班次', '起始站', '發時', '', '終點站', '到時', '乘坐時間', '經由路線', '坐席/房型', '里程', '費用', '訂位確認', '備注'];

const TRAVELLER_FIELDS = [
  ['性別', 'gender'],
  ['出生日期', 'dob'],
  ['國籍', 'nationality'],
  ['護照號碼', 'passport'],
  ['護照有效期', 'passport_expiry'],
  ['電話', 'phone'],
  ['電郵', 'email'],
  ['常旅客號碼', 'frequent_flyer'],
  ['備注', 'notes'],
];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeFilename(value) {
  const cleaned = String(value || t('行程表'))
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || t('行程表');
}

function getDayName(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(getLocale(), { weekday: 'short' }).format(date);
}

function sortGroupTrips(trips, settings) {
  return [...(trips || [])].sort((a, b) => {
    const dc = String(a.date || '').localeCompare(String(b.date || ''));
    if (dc !== 0) return dc;
    const aIsAccom = isAccommodationCategory(a, settings) ? 1 : 0;
    const bIsAccom = isAccommodationCategory(b, settings) ? 1 : 0;
    if (aIsAccom !== bIsAccom) return aIsAccom - bIsAccom;
    return String(a.departure_time || '99:99').localeCompare(String(b.departure_time || '99:99'));
  });
}

export function formatPdfTime(time, _tzOffset, dayOffset = 0) {
  if (!time) return '';
  const offset = Number(dayOffset) || 0;
  return offset ? `${time} +${offset}` : time;
}

export function getReservationLabel(trip) {
  if (!trip?.booking_pdf_url) return 'N/A';
  return String(trip.booking_pdf_file_name || '').trim() || 'PDF';
}

function getSeatLabel(trip) {
  return trip?.seat_class || '';
}

export function buildItineraryRowsForPdf(trips, settings) {
  const rows = [];
  let lastDate = null;

  sortGroupTrips(trips, settings).forEach((trip) => {
    if (trip.date !== lastDate) {
      rows.push({
        type: 'date',
        key: `date-${trip.date || rows.length}`,
        date: trip.date || '',
        dayName: getDayName(trip.date),
      });
      lastDate = trip.date;
    }

    const isSpecial = isSpecialCategory(trip, settings);
    rows.push({
      type: 'trip',
      key: trip.id || `trip-${rows.length}`,
      trip,
      cells: {
        category: categoryLabel(trip.category) || t('未分類'),
        categoryColor: getCategoryColor(trip, settings),
        serviceName: trip.service_name || '',
        departureStation: isSpecial ? '-' : (trip.departure_station || ''),
        departureTime: formatPdfTime(trip.departure_time, trip.departure_tz_offset),
        arrow: !isSpecial && trip.departure_time && trip.arrival_time ? '->' : '',
        arrivalStation: isSpecial ? '-' : (trip.arrival_station || ''),
        arrivalTime: formatPdfTime(trip.arrival_time, trip.arrival_tz_offset, trip.arrival_day_offset),
        duration: formatDuration(trip.duration_minutes) || '-',
        route: trip.route || '-',
        seat: getSeatLabel(trip) || '-',
        distance: trip.distance_km ? `${trip.distance_km} km` : '-',
        fare: formatFare(trip) || '-',
        reservationLabel: getReservationLabel(trip),
        notes: trip.notes || '',
      },
    });
  });

  return rows;
}

function createReportStyles() {
  return `
    .trip-pdf-root {
      position: fixed;
      left: -100000px;
      top: 0;
      z-index: -1;
      background: #f7f9fc;
      color: #172033;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
      font-size: 12px;
      line-height: 1.25;
      padding: 0;
      white-space: nowrap;
    }
    .trip-pdf-page {
      display: inline-block;
      min-width: 1120px;
      background: #f7f9fc;
      border: 1px solid #d9e2ef;
      overflow: hidden;
    }
    .trip-pdf-titlebar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 40px;
      padding: 34px 38px 24px;
      color: #fff;
      background: linear-gradient(135deg, #172033, #24324a);
    }
    .trip-pdf-title {
      font-size: 30px;
      line-height: 1.12;
      font-weight: 850;
      letter-spacing: 0;
    }
    .trip-pdf-meta {
      margin-top: 8px;
      color: #cbd5e1;
      font-size: 13px;
    }
    .trip-pdf-brand {
      color: #cbd5e1;
      font-size: 12px;
      line-height: 1.6;
      text-align: right;
    }
    .trip-pdf-content {
      padding: 24px 28px 22px;
      overflow: visible;
    }
    .trip-pdf-section-title {
      margin: 0 0 12px;
      color: #172033;
      font-size: 16px;
      font-weight: 850;
    }
    .trip-pdf-table {
      width: auto;
      min-width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      table-layout: auto;
      background: #fff;
      border: 1px solid #d9e2ef;
      border-radius: 8px;
      overflow: hidden;
    }
    .trip-pdf-table th,
    .trip-pdf-table td {
      padding: 8px 10px;
      border-right: 1px solid #eef2f7;
      border-bottom: 1px solid #e8edf5;
      color: #172033;
      vertical-align: middle;
      white-space: nowrap;
      word-break: keep-all;
      overflow: visible;
    }
    .trip-pdf-table th:last-child,
    .trip-pdf-table td:last-child {
      border-right: 0;
    }
    .trip-pdf-table th {
      color: #4b5563;
      background: #e8eef7;
      font-size: 11px;
      font-weight: 850;
      text-align: left;
    }
    .trip-pdf-date-row td {
      color: #1d4ed8;
      background: #eff6ff;
      font-size: 12px;
      font-weight: 850;
      letter-spacing: .03em;
    }
    .trip-pdf-type {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 850;
    }
    .trip-pdf-type::before {
      content: "";
      display: inline-block;
      width: 4px;
      height: 18px;
      border-radius: 99px;
      background: currentColor;
    }
    .trip-pdf-mono {
      font-family: "SFMono-Regular", Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .trip-pdf-link {
      color: #2563eb;
      font-weight: 800;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .trip-pdf-travellers {
      margin-top: 28px;
      display: grid;
      grid-template-columns: repeat(2, max-content);
      gap: 14px;
      align-items: start;
    }
    .trip-pdf-traveller {
      min-width: 430px;
      padding: 16px;
      border: 1px solid #d9e2ef;
      border-radius: 8px;
      background: #fff;
    }
    .trip-pdf-traveller-name {
      margin-bottom: 10px;
      font-size: 16px;
      font-weight: 850;
    }
    .trip-pdf-traveller-en {
      margin-left: 8px;
      color: #64748b;
      font-size: 12px;
      font-weight: 750;
    }
    .trip-pdf-fields {
      display: grid;
      grid-template-columns: max-content max-content;
      gap: 6px 22px;
    }
    .trip-pdf-field-label {
      margin-right: 8px;
      color: #64748b;
      font-weight: 800;
    }
    .trip-pdf-empty {
      padding: 18px;
      border: 1px solid #d9e2ef;
      border-radius: 8px;
      background: #fff;
      color: #64748b;
      font-size: 13px;
    }
    .trip-pdf-footer {
      display: flex;
      justify-content: flex-end;
      gap: 40px;
      padding: 12px 28px 16px;
      color: #64748b;
      font-size: 11px;
      border-top: 1px solid #d9e2ef;
    }
  `;
}

function createItineraryTable(rows) {
  const thead = ITINERARY_HEADERS.map(header => `<th>${escapeHtml(t(header))}</th>`).join('');
  const tbody = rows.map(createItineraryRowHtml).join('');

  return `
    <table class="trip-pdf-table">
      <thead><tr>${thead}</tr></thead>
      <tbody>${tbody}</tbody>
    </table>
  `;
}

function createItineraryRowHtml(row) {
  if (row.type === 'date') {
    const dateLabel = [row.date, row.dayName].filter(Boolean).join(' ');
    return `<tr class="trip-pdf-date-row"><td colspan="${ITINERARY_HEADERS.length}">${escapeHtml(dateLabel)}</td></tr>`;
  }

  const { trip, cells } = row;
  const reservation = trip.booking_pdf_url
    ? `<a class="trip-pdf-link" data-reservation-url="${escapeHtml(trip.booking_pdf_url)}" href="${escapeHtml(trip.booking_pdf_url)}">${escapeHtml(cells.reservationLabel)}</a>`
    : `<span>${escapeHtml(cells.reservationLabel)}</span>`;

  return `
    <tr>
      <td><span class="trip-pdf-type" style="color:${escapeHtml(cells.categoryColor)}">${escapeHtml(cells.category)}</span></td>
      <td>${escapeHtml(cells.serviceName)}</td>
      <td>${escapeHtml(cells.departureStation)}</td>
      <td class="trip-pdf-mono">${escapeHtml(cells.departureTime)}</td>
      <td>${escapeHtml(cells.arrow)}</td>
      <td>${escapeHtml(cells.arrivalStation)}</td>
      <td class="trip-pdf-mono">${escapeHtml(cells.arrivalTime)}</td>
      <td class="trip-pdf-mono">${escapeHtml(cells.duration)}</td>
      <td>${escapeHtml(cells.route)}</td>
      <td>${escapeHtml(cells.seat)}</td>
      <td>${escapeHtml(cells.distance)}</td>
      <td>${escapeHtml(cells.fare)}</td>
      <td>${reservation}</td>
      <td>${escapeHtml(cells.notes)}</td>
    </tr>
  `;
}

function createTravellerList(travellers) {
  if (!travellers?.length) {
    return `<div class="trip-pdf-empty">${escapeHtml(t('尚未新增旅客'))}</div>`;
  }

  return `
    <div class="trip-pdf-travellers">
      ${travellers.map((traveller) => `
        <article class="trip-pdf-traveller">
          <div class="trip-pdf-traveller-name">
            ${escapeHtml(traveller.name || t('未命名旅客'))}
            ${traveller.name_en ? `<span class="trip-pdf-traveller-en">${escapeHtml(traveller.name_en)}</span>` : ''}
          </div>
          <div class="trip-pdf-fields">
            ${TRAVELLER_FIELDS.map(([label, key]) => `
              <div><span class="trip-pdf-field-label">${escapeHtml(t(label))}</span>${escapeHtml((key === 'gender' ? t(traveller[key]) : traveller[key]) || '-')}</div>
            `).join('')}
          </div>
        </article>
      `).join('')}
    </div>
  `;
}

function createReportElement({ displayGroupName, groupTrips, travellers, settings }) {
  const rows = buildItineraryRowsForPdf(groupTrips, settings);
  const sortedTrips = sortGroupTrips(groupTrips);
  const startDate = sortedTrips[0]?.date || '';
  const endDate = sortedTrips[sortedTrips.length - 1]?.date || '';
  const dateRange = startDate && endDate ? `${startDate} -> ${endDate}` : t('未定日期');
  const generatedDate = new Date().toISOString().slice(0, 10);

  const wrapper = document.createElement('div');
  wrapper.className = 'trip-pdf-root';
  wrapper.innerHTML = `
    <style>${createReportStyles()}</style>
    <main class="trip-pdf-page">
      <section class="trip-pdf-titlebar">
        <div>
          <div class="trip-pdf-title">${escapeHtml(displayGroupName || t('未命名行程'))}</div>
          <div class="trip-pdf-meta">${escapeHtml(dateRange)} · ${escapeHtml(t('{0} 個行程項目 · {1} 位旅客', { 0: sortedTrips.length, 1: (travellers || []).length }))}</div>
        </div>
        <div class="trip-pdf-brand">
          <div>Trip Record</div>
          <div>${escapeHtml(t('匯出日期'))} ${escapeHtml(generatedDate)}</div>
        </div>
      </section>
      <section class="trip-pdf-content">
        <h2 class="trip-pdf-section-title">${escapeHtml(t('完整行程'))}</h2>
        ${createItineraryTable(rows)}
        <section style="margin-top: 28px;">
          <h2 class="trip-pdf-section-title">${escapeHtml(t('旅客名單'))}</h2>
          ${createTravellerList(travellers)}
        </section>
      </section>
      <footer class="trip-pdf-footer">
        <span class="trip-pdf-page-number">Page 1</span>
      </footer>
    </main>
  `;

  document.body.appendChild(wrapper);

  const page = /** @type {HTMLElement | null} */ (wrapper.querySelector('.trip-pdf-page'));
  if (!page) throw new Error(t('PDF 版面建立失敗'));
  page.style.width = `${Math.ceil(page.scrollWidth)}px`;

  return wrapper;
}

function createReportMetadata({ displayGroupName, groupTrips, travellers }) {
  const sortedTrips = sortGroupTrips(groupTrips);
  const startDate = sortedTrips[0]?.date || '';
  const endDate = sortedTrips[sortedTrips.length - 1]?.date || '';
  return {
    title: displayGroupName || t('未命名行程'),
    generatedDate: new Date().toISOString().slice(0, 10),
    dateRange: startDate && endDate ? `${startDate} -> ${endDate}` : t('未定日期'),
    tripCount: sortedTrips.length,
    travellerCount: (travellers || []).length,
  };
}

function createTitlebarHtml(meta) {
  return `
    <section class="trip-pdf-titlebar">
      <div>
        <div class="trip-pdf-title">${escapeHtml(meta.title)}</div>
        <div class="trip-pdf-meta">${escapeHtml(meta.dateRange)} · ${escapeHtml(t('{0} 個行程項目 · {1} 位旅客', { 0: meta.tripCount, 1: meta.travellerCount }))}</div>
      </div>
      <div class="trip-pdf-brand">
        <div>Trip Record</div>
        <div>${escapeHtml(t('匯出日期'))} ${escapeHtml(meta.generatedDate)}</div>
      </div>
    </section>
  `;
}

function createFooterHtml() {
  return `
    <footer class="trip-pdf-footer">
      <span class="trip-pdf-page-number">Page</span>
    </footer>
  `;
}

function createPage(root, meta, pageWidthPx, pageHeightPx, { showTitlebar = false } = {}) {
  const page = document.createElement('main');
  page.className = 'trip-pdf-page';
  page.style.width = `${pageWidthPx}px`;
  page.style.height = `${pageHeightPx}px`;
  page.innerHTML = `
    ${showTitlebar ? createTitlebarHtml(meta) : ''}
    <section class="trip-pdf-content"></section>
    ${createFooterHtml()}
  `;
  root.appendChild(page);
  return {
    page,
    content: /** @type {HTMLElement} */ (page.querySelector('.trip-pdf-content')),
  };
}

function createItinerarySection(content) {
  const thead = ITINERARY_HEADERS.map(header => `<th>${escapeHtml(t(header))}</th>`).join('');
  content.insertAdjacentHTML('beforeend', `
    <h2 class="trip-pdf-section-title">${escapeHtml(t('完整行程'))}</h2>
    <table class="trip-pdf-table">
      <thead><tr>${thead}</tr></thead>
      <tbody></tbody>
    </table>
  `);
  return /** @type {HTMLElement} */ (content.querySelector('.trip-pdf-table tbody'));
}

function groupItineraryRows(rows) {
  const groups = [];
  let current = null;

  rows.forEach((row) => {
    if (row.type === 'date') {
      current = { dateRow: row, trips: [] };
      groups.push(current);
      return;
    }
    if (!current) {
      current = { dateRow: null, trips: [] };
      groups.push(current);
    }
    current.trips.push(row);
  });

  return groups;
}

function appendHtmlAndCheck(page, container, html, pageHeightPx) {
  container.insertAdjacentHTML('beforeend', html);
  const node = container.lastElementChild;
  if (page.scrollHeight <= pageHeightPx + 1) return true;
  node?.remove();
  return false;
}

function htmlFits(page, container, html, pageHeightPx) {
  const childCount = container.children.length;
  container.insertAdjacentHTML('beforeend', html);
  const fits = page.scrollHeight <= pageHeightPx + 1;
  while (container.children.length > childCount) {
    container.lastElementChild?.remove();
  }
  return fits;
}

function createTravellerCardHtml(traveller) {
  return `
    <article class="trip-pdf-traveller">
      <div class="trip-pdf-traveller-name">
        ${escapeHtml(traveller.name || t('未命名旅客'))}
        ${traveller.name_en ? `<span class="trip-pdf-traveller-en">${escapeHtml(traveller.name_en)}</span>` : ''}
      </div>
      <div class="trip-pdf-fields">
        ${TRAVELLER_FIELDS.map(([label, key]) => `
          <div><span class="trip-pdf-field-label">${escapeHtml(t(label))}</span>${escapeHtml((key === 'gender' ? t(traveller[key]) : traveller[key]) || '-')}</div>
        `).join('')}
      </div>
    </article>
  `;
}

function createTravellerSection(content) {
  content.insertAdjacentHTML('beforeend', `
    <section class="trip-pdf-traveller-section" style="margin-top: 28px;">
      <h2 class="trip-pdf-section-title">${escapeHtml(t('旅客名單'))}</h2>
      <div class="trip-pdf-travellers"></div>
    </section>
  `);
  const section = /** @type {HTMLElement} */ (content.querySelector('.trip-pdf-traveller-section:last-child'));
  return {
    section,
    grid: /** @type {HTMLElement} */ (section.querySelector('.trip-pdf-travellers')),
  };
}

function setPageNumbers(root) {
  const pages = [...root.querySelectorAll('.trip-pdf-page')];
  pages.forEach((page, index) => {
    const number = page.querySelector('.trip-pdf-page-number');
    if (number) number.textContent = `Page ${index + 1} / ${pages.length}`;
  });
}

function createPaginatedReportElement({ displayGroupName, groupTrips, travellers, settings, pageWidthPx, pageHeightPx }) {
  const rows = buildItineraryRowsForPdf(groupTrips, settings);
  const meta = createReportMetadata({ displayGroupName, groupTrips, travellers });
  const wrapper = document.createElement('div');
  wrapper.className = 'trip-pdf-root';
  wrapper.innerHTML = `<style>${createReportStyles()}</style>`;
  document.body.appendChild(wrapper);

  let current = createPage(wrapper, meta, pageWidthPx, pageHeightPx, { showTitlebar: true });
  let tbody = createItinerarySection(current.content);
  let rowCountOnPage = 0;

  const startItineraryPage = () => {
    current = createPage(wrapper, meta, pageWidthPx, pageHeightPx);
    tbody = createItinerarySection(current.content);
    rowCountOnPage = 0;
  };

  const addRow = (row) => {
    const html = createItineraryRowHtml(row);
    if (appendHtmlAndCheck(current.page, tbody, html, pageHeightPx)) {
      rowCountOnPage += 1;
      return;
    }

    if (rowCountOnPage > 0) startItineraryPage();
    tbody.insertAdjacentHTML('beforeend', html);
    rowCountOnPage += 1;
  };

  groupItineraryRows(rows).forEach((group) => {
    const firstTrip = group.trips[0];
    if (group.dateRow && firstTrip && rowCountOnPage > 0) {
      const groupStartFits = htmlFits(
        current.page,
        tbody,
        `${createItineraryRowHtml(group.dateRow)}${createItineraryRowHtml(firstTrip)}`,
        pageHeightPx
      );
      if (!groupStartFits) startItineraryPage();
    }

    if (group.dateRow) addRow(group.dateRow);
    group.trips.forEach(addRow);
  });

  const addTravellersOnNewPage = () => {
    current = createPage(wrapper, meta, pageWidthPx, pageHeightPx);
    return createTravellerSection(current.content);
  };

  let travellerSection = createTravellerSection(current.content);
  if (current.page.scrollHeight > pageHeightPx + 1) {
    travellerSection.section.remove();
    travellerSection = addTravellersOnNewPage();
  }

  if (!travellers?.length) {
    if (!appendHtmlAndCheck(current.page, travellerSection.grid, `<div class="trip-pdf-empty">${escapeHtml(t('尚未新增旅客'))}</div>`, pageHeightPx)) {
      travellerSection.section.remove();
      travellerSection = addTravellersOnNewPage();
      travellerSection.grid.insertAdjacentHTML('beforeend', `<div class="trip-pdf-empty">${escapeHtml(t('尚未新增旅客'))}</div>`);
    }
  } else {
    travellers.forEach((traveller) => {
      const cardHtml = createTravellerCardHtml(traveller);
      if (appendHtmlAndCheck(current.page, travellerSection.grid, cardHtml, pageHeightPx)) return;

      travellerSection = addTravellersOnNewPage();
      travellerSection.grid.insertAdjacentHTML('beforeend', cardHtml);
    });
  }

  setPageNumbers(wrapper);
  return wrapper;
}

function getLinkRects(root, pageWidthPx, pageHeightMm) {
  const rootRect = root.getBoundingClientRect();
  return [...root.querySelectorAll('[data-reservation-url]')].map((link) => {
    const rect = link.getBoundingClientRect();
    return {
      url: link.getAttribute('data-reservation-url'),
      x: (rect.left - rootRect.left) / pageWidthPx,
      y: (rect.top - rootRect.top) / root.clientHeight * pageHeightMm,
      w: rect.width / pageWidthPx,
      h: rect.height / root.clientHeight * pageHeightMm,
    };
  }).filter(link => link.url);
}

export async function exportGroupedTripPdf({ displayGroupName, groupTrips, travellers, settings }) {
  const measureRoot = createReportElement({ displayGroupName, groupTrips, travellers, settings });
  let root = null;
  const measurePage = /** @type {HTMLElement | null} */ (measureRoot.querySelector('.trip-pdf-page'));
  if (!measurePage) {
    measureRoot.remove();
    throw new Error(t('PDF 版面建立失敗'));
  }

  try {
    const pageWidthPx = Math.ceil(measurePage.scrollWidth);
    const pdfWidthMm = Math.max(MIN_LANDSCAPE_WIDTH_MM, Math.ceil(pageWidthPx * PX_TO_MM) + PDF_MARGIN_MM * 2);
    const pageHeightMm = LANDSCAPE_HEIGHT_MM;
    const contentHeightMm = pageHeightMm - PDF_MARGIN_MM * 2;
    const imageWidthMm = pdfWidthMm - PDF_MARGIN_MM * 2;
    const pageHeightPx = Math.floor(contentHeightMm / imageWidthMm * pageWidthPx);
    measureRoot.remove();

    root = createPaginatedReportElement({
      displayGroupName,
      groupTrips,
      travellers,
      settings,
      pageWidthPx,
      pageHeightPx,
    });
    const pages = Array.from(root.querySelectorAll('.trip-pdf-page'));

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [pdfWidthMm, pageHeightMm],
      compress: true,
    });

    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      const page = /** @type {HTMLElement} */ (pages[pageIndex]);
      if (pageIndex > 0) doc.addPage([pdfWidthMm, pageHeightMm], 'landscape');

      const canvas = await html2canvas(page, {
        backgroundColor: '#f7f9fc',
        scale: CAPTURE_SCALE,
        useCORS: true,
        logging: false,
        width: pageWidthPx,
        height: pageHeightPx,
        windowWidth: pageWidthPx,
        windowHeight: pageHeightPx,
      });

      doc.addImage(canvas.toDataURL('image/png'), 'PNG', PDF_MARGIN_MM, PDF_MARGIN_MM, imageWidthMm, contentHeightMm);
      getLinkRects(page, pageWidthPx, contentHeightMm).forEach((link) => {
        doc.link(
          PDF_MARGIN_MM + link.x * imageWidthMm,
          PDF_MARGIN_MM + link.y,
          link.w * imageWidthMm,
          link.h,
          { url: link.url }
        );
      });
    }

    const sortedTrips = sortGroupTrips(groupTrips);
    const startDate = sortedTrips[0]?.date || t('未定日期');
    doc.save(`${sanitizeFilename(t('行程表-{0}-{1}', { 0: displayGroupName || t('未命名行程'), 1: startDate }))}.pdf`);
  } finally {
    measureRoot.remove();
    root?.remove();
  }
}
