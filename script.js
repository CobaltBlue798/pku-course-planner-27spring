let allCourses = [];
const PLANS_STORAGE_KEY = "coursePlans_2027spring";
let planState;
let selectedCourses = [];
const availableDays = new Set();
const availablePeriodGroups = new Set();
const periodGroups = [
  { label: "1–2节", start: 1, end: 2 },
  { label: "3–4节", start: 3, end: 4 },
  { label: "5–6节", start: 5, end: 6 },
  { label: "7–9节", start: 7, end: 9 },
  { label: "10–11节", start: 10, end: 11 },
  { label: "12–13节", start: 12, end: 13 }
];

function loadPlans(currentCourses = []) {
  const saved = localStorage.getItem(PLANS_STORAGE_KEY);
  if (saved) {
    try {
      const state = JSON.parse(saved);
      if (state.plans?.length === 3 &&
          Number.isInteger(state.activeIndex) &&
          state.activeIndex >= 0 && state.activeIndex < 3 &&
          state.plans.every(plan => typeof plan.name === "string" && Array.isArray(plan.courses))) {
        return state;
      }
    } catch (error) {
      console.error("课表方案读取失败", error);
    }
    alert("已保存的课表方案格式异常，请先备份浏览器数据；本次不会覆盖原记录。");
    throw new Error("课表方案格式异常");
  }

  // 优先读取本学期的旧版记录。即使用户曾清空，也不回退到其他学期。
  const semesterCache = localStorage.getItem("selectedCourses_2027spring");
  const legacyCache = semesterCache === null
    ? localStorage.getItem("selectedCourses")
    : semesterCache;
  let previousCourses = [];
  if (legacyCache !== null) {
    try {
      previousCourses = JSON.parse(legacyCache);
      if (!Array.isArray(previousCourses) ||
          !previousCourses.every(course => course && typeof course === "object" && !Array.isArray(course))) {
        throw new Error("旧课表不是有效的课程列表");
      }
    } catch (error) {
      alert("原有课表记录读取失败，已保留原记录，本次不会用空课表覆盖。请先备份浏览器数据。");
      throw error;
    }

    // 最早的存储名称由同一域名下所有学期共用，只迁移本学期能匹配的课程。
    if (semesterCache === null) {
      const courseKey = course => course["记录ID"] || (
        course["执行计划编号"]
          ? [course["课程号"] || "", course["班号"] || "", course["执行计划编号"]].join("_")
          : null
      );
      const currentIds = new Set(currentCourses.map(courseKey).filter(Boolean));
      previousCourses = previousCourses.filter(course => currentIds.has(courseKey(course)));
    }
  }
  // 原始 localStorage 记录不删除、不改写，迁移结果另存为多方案记录。
  return {
    activeIndex: 0,
    plans: ["课表一", "课表二", "课表三"].map((name, index) => ({
      name,
      courses: index === 0 && Array.isArray(previousCourses) ? previousCourses : []
    }))
  };
}

function renderPlanControls() {
  document.getElementById("timetableTitle").textContent = planState.plans[planState.activeIndex].name;
  const select = document.getElementById("planSelect");
  select.replaceChildren();
  planState.plans.forEach((plan, index) => {
    const option = document.createElement("option");
    option.value = index;
    option.textContent = plan.name;
    select.appendChild(option);
  });
  const target = document.getElementById("copyPlanTarget");
  const previousTarget = target.value;
  target.replaceChildren();
  planState.plans.forEach((plan, index) => {
    if (index === planState.activeIndex) return;
    const option = document.createElement("option");
    option.value = index;
    option.textContent = plan.name;
    target.appendChild(option);
  });
  if (previousTarget !== "" && Number(previousTarget) !== planState.activeIndex) target.value = previousTarget;
  target.disabled = false;
  document.getElementById("copyPlanBtn").disabled = false;
  select.value = planState.activeIndex;
  select.disabled = false;
  document.getElementById("renamePlanBtn").disabled = false;
}

function switchPlan(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 3) return;
  planState.plans[planState.activeIndex].courses = selectedCourses;
  planState.activeIndex = index;
  selectedCourses = planState.plans[index].courses;
  normalizeCourses();
  saveSelected();
  renderPlanControls();
  renderCourseList();
  renderSelectedCourses();
  renderTimetable();
}

function renamePlan() {
  const plan = planState.plans[planState.activeIndex];
  const input = prompt("为当前课表命名（最多 30 个字）：", plan.name);
  if (input === null) return;
  const name = input.trim();
  if (!name || name.length > 30) {
    alert("请输入 1–30 个字的课表名称。");
    return;
  }
  plan.name = name;
  saveSelected();
  renderPlanControls();
}

const dayOrder = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
const dayShort = {
  "星期一": "周一",
  "星期二": "周二",
  "星期三": "周三",
  "星期四": "周四",
  "星期五": "周五",
  "星期六": "周六",
  "星期日": "周日",
};

const periods = Array.from({ length: 13 }, (_, i) => i + 1);

const PAGE_SIZE = 30;
let currentPage = 1;

const courseColors = [
  "#F8D7DA", "#D8EAFE", "#DFF3E3", "#FFF0B8", "#E7DCF8",
  "#FFDCC8", "#D7F2F0", "#F6D7EA", "#E9E3D5", "#DDE7C7",
  "#FAD7A0", "#D6DBF5", "#CFE8D5", "#F5D5CB"
];

async function init() {
  try {
    const res = await fetch("courses.json", { cache: "no-cache" });
    if (!res.ok) {
      throw new Error(`无法加载 courses.json：${res.status}`);
    }

    allCourses = await res.json();
    console.log("课程总数：", allCourses.length);

    planState = loadPlans(allCourses);
    selectedCourses = planState.plans[planState.activeIndex].courses;
    normalizeCourses();
    saveSelected();
    renderPlanControls();
    initFilters();
    initAvailabilityDropdowns();
    bindEvents();
    renderCourseList();
    renderSelectedCourses();
    renderTimetable();
  } catch (err) {
    document.getElementById("planSaveStatus").textContent = `课表初始化失败：${err.message}。已保存的课表记录不会被清除。`;
    document.getElementById("courseList").innerHTML = `
      <div class="course-card">
        <div class="course-title">数据加载失败</div>
        <p>请确认 courses.json 与 index.html 在同一个文件夹中，并且使用本地服务器打开页面。</p>
        <p><code>python -m http.server 8000</code></p>
        <p>${escapeHtml(err.message)}</p>
      </div>
    `;
    console.error(err);
  }
}

function normalizeCourses() {
  allCourses = allCourses.map((course, index) => {
    if (!course["记录ID"]) {
      course["记录ID"] = [
        course["课程号"] || "",
        course["班号"] || "",
        course["执行计划编号"] || index
      ].join("_");
    }

    return {
      "序号": course["序号"] || "",
      "课程号": course["课程号"] || "",
      "课程名称": course["课程名称"] || "",
      "课程类型": course["课程类型"] || "",
      "开课单位": course["开课单位"] || "",
      "班号": course["班号"] || "",
      "学分": course["学分"] || "",
      "起止周": course["起止周"] || "",
      "上课时间": course["上课时间"] || "",
      "教师": course["教师"] || "",
      "备注": course["备注"] || "",
      "执行计划编号": course["执行计划编号"] || "",
      "记录ID": course["记录ID"],
      "显示课程名": course["显示课程名"] || course["课程名称"] || "未命名课程",
      "显示教师": course["显示教师"] || course["教师"] || "教师未列出",
      "课表颜色": course["课表颜色"] || "",
    };
  });

  selectedCourses = selectedCourses.map(course => ({
    ...course,
    "显示课程名": course["显示课程名"] || course["课程名称"] || "未命名课程",
    "显示教师": course["显示教师"] || course["教师"] || "教师未列出",
    "课表颜色": course["课表颜色"] || "",
  }));
}

function initFilters() {
  const departments = [
    ...new Set(allCourses.map(c => c["开课单位"]).filter(Boolean))
  ].sort();

  const types = [
    ...new Set(allCourses.map(c => c["课程类型"]).filter(Boolean))
  ].sort();

  fillSelect("departmentSelect", ["全部", ...departments]);
  fillSelect("typeSelect", ["全部", ...types]);

  document.getElementById("departmentSelect").value = "全部";
  document.getElementById("typeSelect").value = "全部";
}

function fillSelect(id, values) {
  const select = document.getElementById(id);
  select.innerHTML = "";

  values.forEach(v => {
    const option = document.createElement("option");
    option.value = v;
    option.textContent = v;
    select.appendChild(option);
  });
}

function runSearch() {
  currentPage = 1;
  renderCourseList();
}

function bindEvents() {
  document.getElementById("copyPlanBtn").addEventListener("click", copyPlan);
  document.getElementById("downloadImageBtn").addEventListener("click", downloadTimetableImage);
  document.getElementById("availabilityEnabled").addEventListener("change", runSearch);
  document.getElementById("planSelect").addEventListener("change", event => {
    switchPlan(Number(event.target.value));
  });
  document.getElementById("renamePlanBtn").addEventListener("click", renamePlan);

  document.getElementById("searchBtn").addEventListener("click", runSearch);

  document.getElementById("keywordInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      runSearch();
    }
  });

  document.getElementById("departmentSelect").addEventListener("change", runSearch);
  document.getElementById("typeSelect").addEventListener("change", runSearch);
  document.getElementById("onlyWithTime").addEventListener("change", runSearch);

  document.getElementById("prevPageBtn").addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      renderCourseList();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  document.getElementById("nextPageBtn").addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(filterCourses().length / PAGE_SIZE));
    if (currentPage < totalPages) {
      currentPage += 1;
      renderCourseList();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  document.getElementById("clearSelectedBtn").addEventListener("click", () => {
    const ok = confirm("确定要清空当前课表吗？这个操作不能撤销。");
    if (!ok) return;

    selectedCourses = [];
    saveSelected();
    renderCourseList();
    renderSelectedCourses();
    renderTimetable();
  });

  document.getElementById("downloadCsvBtn").addEventListener("click", downloadTimetableCsv);

  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
}

function filterCourses() {
  const keyword = document.getElementById("keywordInput").value.trim().toLowerCase();
  const department = document.getElementById("departmentSelect").value;
  const type = document.getElementById("typeSelect").value;
  const onlyWithTime = document.getElementById("onlyWithTime").checked;

  return allCourses.filter(c => {
    const text = [
      c["课程名称"],
      c["课程号"],
      c["教师"],
      c["开课单位"],
      c["课程类型"],
      c["备注"],
    ].join(" ").toLowerCase();

    if (document.getElementById("availabilityEnabled").checked && !fitsAvailability(c)) return false;
    if (keyword && !text.includes(keyword)) return false;
    if (department !== "全部" && c["开课单位"] !== department) return false;
    if (type !== "全部" && c["课程类型"] !== type) return false;
    if (onlyWithTime && !String(c["上课时间"]).trim()) return false;

    return true;
  });
}

function renderCourseList() {
  const list = document.getElementById("courseList");
  const filtered = filterCourses();

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  if (currentPage > totalPages) {
    currentPage = totalPages;
  }

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const endIndex = startIndex + PAGE_SIZE;
  const pageCourses = filtered.slice(startIndex, endIndex);

  document.getElementById("resultCount").textContent = `查询结果：${filtered.length}`;
  document.getElementById("selectedCount").textContent = `已选：${selectedCourses.length}`;

  const pageInfo = document.getElementById("pageInfo");
  const prevBtn = document.getElementById("prevPageBtn");
  const nextBtn = document.getElementById("nextPageBtn");

  if (pageInfo && prevBtn && nextBtn) {
    pageInfo.textContent = `第 ${currentPage} / ${totalPages} 页`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
  }

  list.innerHTML = "";

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="course-card">
        <div class="course-title">没有找到符合条件的课程</div>
        <p>可以尝试减少关键词，或调整开课单位/课程类型筛选。</p>
      </div>
    `;
    return;
  }

  pageCourses.forEach(course => {
    const isSelected = selectedCourses.some(c => c["记录ID"] === course["记录ID"]);

    const card = document.createElement("div");
    card.className = "course-card";

    card.innerHTML = `
      <div class="course-title">${escapeHtml(course["课程名称"] || "未命名课程")}</div>

      <div>
        <span class="pill">${escapeHtml(course["课程类型"] || "课程类型未列出")}</span>
        <span class="pill">${escapeHtml(course["开课单位"] || "开课单位未列出")}</span>
        <span class="pill">${escapeHtml(course["学分"] || "?")} 学分</span>
      </div>

      <div class="course-grid">
        <div><b>教师：</b>${escapeHtml(course["教师"] || "教师未列出")}</div>
        <div><b>周次：</b>${escapeHtml(course["起止周"] || "未列出")}</div>
        <div><b>课程号/班号：</b>${escapeHtml(course["课程号"] || "")} / ${escapeHtml(course["班号"] || "")}</div>
        <div><b>备注：</b>${escapeHtml(course["备注"] || "无")}</div>
        <div><b>时间：</b>${escapeHtml(course["上课时间"] || "时间未列出")}</div>
      </div>

      <button class="add-course-btn">${isSelected ? "已加入" : "＋ 加入课表"}</button>
    `;

    const btn = card.querySelector(".add-course-btn");
    btn.disabled = isSelected;

    if (!isSelected) {
      btn.addEventListener("click", () => addCourse(course));
    }

    list.appendChild(card);
  });
}

function addCourse(course) {
  const alreadySelected = selectedCourses.some(c => c["记录ID"] === course["记录ID"]);
  if (alreadySelected) {
    alert("这门课已经在你的课表里了。");
    return;
  }

  // 课号互斥：同一课程号不能重复选择不同班号
  const sameCourseCode = selectedCourses.find(c =>
    String(c["课程号"] || "").trim() !== "" &&
    String(c["课程号"] || "").trim() === String(course["课程号"] || "").trim()
  );

  if (sameCourseCode) {
    alert(
      `课号互斥：你已经选择了同一课程号的课程。\n\n` +
      `已选课程：${sameCourseCode["课程名称"] || "未命名课程"} ` +
      `（课程号：${sameCourseCode["课程号"] || "未列出"}，班号：${sameCourseCode["班号"] || "未列出"}）\n\n` +
      `当前课程：${course["课程名称"] || "未命名课程"} ` +
      `（课程号：${course["课程号"] || "未列出"}，班号：${course["班号"] || "未列出"}）\n\n` +
      `如果想换班，请先在“我的课表”中删除已选的同课程号课程。`
    );
    return;
  }

  const newCourse = {
    ...course,
    "课表颜色": "",
  };

  const allowConflict = document.getElementById("allowConflict").checked;
  const conflict = findConflict(newCourse);

  if (conflict && !allowConflict) {
    alert(`时间冲突：与《${conflict.course["课程名称"]}》冲突。\n冲突时段：${conflict.detail}`);
    return;
  }

  if (conflict && allowConflict) {
    alert(`已添加，但存在冲突：与《${conflict.course["课程名称"]}》冲突。`);
  }

  selectedCourses.push(newCourse);
  saveSelected();
  renderCourseList();
  renderSelectedCourses();
  renderTimetable();
}

function saveSelected() {
  planState.plans[planState.activeIndex].courses = selectedCourses;
  try {
    localStorage.setItem(PLANS_STORAGE_KEY, JSON.stringify(planState));
    document.getElementById("planSaveStatus").textContent = "";
  } catch (error) {
    document.getElementById("planSaveStatus").textContent = "保存失败，请勿关闭页面；请检查浏览器是否允许存储或导出当前课表。";
    console.error("课表保存失败", error);
  }
}

function renderSelectedCourses() {
  const container = document.getElementById("selectedList");
  container.innerHTML = "";

  document.getElementById("selectedCount").textContent = `已选：${selectedCourses.length}`;

  if (selectedCourses.length === 0) {
    container.innerHTML = `
      <div class="course-card">
        <div class="course-title">还没有添加课程</div>
        <p>请先在“课程查询”中添加课程。</p>
      </div>
    `;
    return;
  }

  const summary = document.createElement("div");
  summary.className = "course-card";
  summary.innerHTML = `
    <div class="course-title">当前方案</div>
    <p>已选 ${selectedCourses.length} 门课程，共 ${getTotalCredit()} 学分。</p>
  `;
  container.appendChild(summary);

  selectedCourses.forEach((course, index) => {
    const card = document.createElement("div");
    card.className = "course-card";

    card.innerHTML = `
      <div class="course-title">${escapeHtml(course["课程名称"] || "未命名课程")}</div>

      <div>
        <span class="pill">${escapeHtml(course["课程类型"] || "课程类型未列出")}</span>
        <span class="pill">${escapeHtml(course["开课单位"] || "开课单位未列出")}</span>
        <span class="pill">${escapeHtml(course["学分"] || "?")} 学分</span>
      </div>

      <div class="course-grid">
        <div><b>教师：</b>${escapeHtml(course["教师"] || "教师未列出")}</div>
        <div><b>周次：</b>${escapeHtml(course["起止周"] || "未列出")}</div>
        <div><b>课程号/班号：</b>${escapeHtml(course["课程号"] || "")} / ${escapeHtml(course["班号"] || "")}</div>
        <div><b>备注：</b>${escapeHtml(course["备注"] || "无")}</div>
        <div><b>时间：</b>${escapeHtml(course["上课时间"] || "时间未列出")}</div>
      </div>

      <button class="delete-course-btn">删除</button>
    `;

    card.querySelector(".delete-course-btn").addEventListener("click", () => {
      selectedCourses.splice(index, 1);
      saveSelected();
      renderCourseList();
      renderSelectedCourses();
      renderTimetable();
    });

    container.appendChild(card);
  });
}

function renderTimetable() {
  const container = document.getElementById("timetable");
  const slots = buildSlots();
  const widths = calculateColumnWidths(slots);

  let html = `
    <div class="timetable-wrap">
      <table class="timetable-table">
        <colgroup>
          <col style="width: ${widths.periodWidth}%;">
          ${widths.dayWidths.map(w => `<col style="width: ${w}%;">`).join("")}
        </colgroup>
        <thead>
          <tr>
            <th class="period-head">节次</th>
            ${dayOrder.map(day => `<th>${dayShort[day]}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
  `;

  periods.forEach(period => {
    const isEmptyRow = dayOrder.every(day => slots[period][day].length === 0);
    html += `<tr${isEmptyRow ? ' class="empty-period-row"' : ""}><th class="period-cell">第${period}节</th>`;

    dayOrder.forEach(day => {
      const items = slots[period][day];

      if (items.length === 0) {
        html += `<td class="empty-cell"></td>`;
      } else {
        html += `<td>`;
        items.forEach(item => {
          html += `
            <div class="course-block" style="background:${escapeAttr(item.color)}" title="${escapeAttr(item.name)}${item.weekLabel ? "｜" + escapeAttr(item.weekLabel) : ""}｜${escapeAttr(item.teacher)}">
              <div class="course-name">
                ${escapeHtml(item.name)}
                ${item.weekLabel ? `<span class="week-label name-week-label">${escapeHtml(item.weekLabel)}</span>` : ""}
              </div>
              <div class="teacher">${escapeHtml(item.teacher)}</div>
            </div>
          `;
        });
        html += `</td>`;
      }
    });

    html += `</tr>`;
  });

  html += `
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = html;
}

function calculateColumnWidths(slots) {
  const periodWidth = 8;

  const dayStats = dayOrder.map(day => {
    let maxTextLength = 0;
    let itemCount = 0;

    periods.forEach(period => {
      slots[period][day].forEach(item => {
        const name = String(item.name || "");
        const teacher = String(item.teacher || "");
        const weekLabel = String(item.weekLabel || "");

        // 同时考虑课程名、教师名、单双周标签
        const combinedText = `${name}${teacher}${weekLabel}`;

        maxTextLength = Math.max(
          maxTextLength,
          name.length,
          teacher.length,
          combinedText.length * 0.72
        );

        itemCount += 1;
      });
    });

    return {
      day,
      maxTextLength,
      itemCount,
      isEmpty: itemCount === 0,
    };
  });

  const dayScores = dayStats.map(stat => {
    // 完全没课的日期给更低基础分，明显变窄
    if (stat.isEmpty) {
      return 0.55;
    }

    // 有课日期：基础分 + 文本长度权重 + 课程数量权重
    return (
      1.0 +
      Math.min(stat.maxTextLength, 24) * 0.06 +
      Math.min(stat.itemCount, 14) * 0.035
    );
  });

  const totalScore = dayScores.reduce((a, b) => a + b, 0);
  const remainingWidth = 100 - periodWidth;

  let dayWidths = dayScores.map((score, index) => {
    const stat = dayStats[index];
    const width = (score / totalScore) * remainingWidth;

    // 空日期更窄；有课日期保底宽一点
    if (stat.isEmpty) {
      return Math.max(6.5, Math.min(9.5, width));
    }

    return Math.max(10.5, Math.min(19.5, width));
  });

  // 重新缩放，保证总宽度刚好等于 remainingWidth
  const adjustedTotal = dayWidths.reduce((a, b) => a + b, 0);
  const scale = remainingWidth / adjustedTotal;

  dayWidths = dayWidths.map(w => w * scale);

  return {
    periodWidth,
    dayWidths,
  };
}

function buildSlots() {
  const slots = {};

  periods.forEach(period => {
    slots[period] = {};
    dayOrder.forEach(day => {
      slots[period][day] = [];
    });
  });

  selectedCourses.forEach((course, index) => {
    const times = parseTime(course["上课时间"] || "", course["起止周"] || "");
    const name = course["课程名称"] || "未命名课程";
const teacher = course["教师"] || "教师未列出";
    const color = validColor(course["课表颜色"]) ? course["课表颜色"] : courseColors[index % courseColors.length];

    times.forEach(t => {
      if (!dayOrder.includes(t.day)) return;

      for (let p = t.start; p <= t.end; p++) {
        if (slots[p] && slots[p][t.day]) {
          slots[p][t.day].push({
            name,
            teacher,
            color,
            weekLabel: getWeekLabel(t),
          });
        }
      }
    });
  });

  return slots;
}

function parseWeeks(qzz) {
  if (!qzz) return new Set();

  const weeks = new Set();
  const parts = String(qzz).split(/[，,、;；]\s*/);

  parts.forEach(part => {
    part = part.trim();
    if (!part) return;

    const rangeMatch = part.match(/(\d+)\s*-\s*(\d+)/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      for (let i = start; i <= end; i++) weeks.add(i);
      return;
    }

    const singleMatch = part.match(/^\d+$/);
    if (singleMatch) {
      weeks.add(Number(part));
    }
  });

  return weeks;
}

function parseTime(timeText, qzz = "") {
  const results = [];
  if (!timeText) return results;

  const baseWeeks = parseWeeks(qzz);
  const parts = String(timeText).split(/[；;]\s*/);

  parts.forEach(part => {
    const dayMatch = part.match(/星期[一二三四五六日天]/);
    const periodMatch = part.match(/第\s*(\d+)\s*节\s*-\s*第\s*(\d+)\s*节/);

    if (!dayMatch || !periodMatch) return;

    let day = dayMatch[0];
    if (day === "星期天") day = "星期日";

    const start = Number(periodMatch[1]);
    const end = Number(periodMatch[2]);

    let weeks = new Set(baseWeeks);

    if (part.includes("单") && weeks.size > 0) {
      weeks = new Set([...weeks].filter(w => w % 2 === 1));
    } else if (part.includes("双") && weeks.size > 0) {
      weeks = new Set([...weeks].filter(w => w % 2 === 0));
    }

    results.push({
      day,
      start,
      end,
      weeks,
      raw: part.trim(),
    });
  });

  return results;
}

function getWeekLabel(slot) {
  const raw = String(slot.raw || "");

  if (raw.includes("单")) {
    return "单周";
  }

  if (raw.includes("双")) {
    return "双周";
  }

  return "";
}

function findConflict(newCourse) {
  const newTimes = parseTime(newCourse["上课时间"] || "", newCourse["起止周"] || "");

  for (const oldCourse of selectedCourses) {
    const oldTimes = parseTime(oldCourse["上课时间"] || "", oldCourse["起止周"] || "");

    for (const oldT of oldTimes) {
      for (const newT of newTimes) {
        if (oldT.day !== newT.day) continue;

        const periodOverlap = !(newT.end < oldT.start || newT.start > oldT.end);
        if (!periodOverlap) continue;

        if (oldT.weeks.size > 0 && newT.weeks.size > 0) {
          const weekOverlap = [...oldT.weeks].some(w => newT.weeks.has(w));
          if (!weekOverlap) continue;
        }

        return {
          course: oldCourse,
          detail: `${oldT.raw} ↔ ${newT.raw}`,
        };
      }
    }
  }

  return null;
}

function getTotalCredit() {
  const total = selectedCourses.reduce((sum, course) => {
    const credit = parseFloat(course["学分"] || "0");
    return sum + (Number.isFinite(credit) ? credit : 0);
  }, 0);

  return Number.isInteger(total) ? String(total) : total.toFixed(1);
}

function downloadTimetableCsv() {
  const slots = buildSlots();

  const rows = [];
  rows.push(["节次", "周一", "周二", "周三", "周四", "周五", "周六", "周日"]);

  periods.forEach(period => {
    const row = [`第${period}节`];

    dayOrder.forEach(day => {
      const cell = slots[period][day]
        .map(item => `${item.name}\n${item.teacher}${item.weekLabel ? "｜" + item.weekLabel : ""}`)
        .join("\n---\n");

      row.push(cell);
    });

    rows.push(row);
  });

  const csv = rows.map(row => row.map(csvEscape).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "my_weekly_timetable.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function switchTab(tabName) {
  document.querySelectorAll(".tab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });

  document.getElementById("searchTab").classList.toggle("active", tabName === "search");
  document.getElementById("scheduleTab").classList.toggle("active", tabName === "schedule");
}

function validColor(value) {
  return /^#[0-9a-fA-F]{3}$/.test(value) || /^#[0-9a-fA-F]{6}$/.test(value);
}

function csvEscape(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function copyPlan() {
  const value = document.getElementById("copyPlanTarget").value;
  if (value === "") return;
  const index = Number(value);
  if (!Number.isInteger(index) || index < 0 || index >= 3 || index === planState.activeIndex) return;
  const target = planState.plans[index];
  if (!confirm(`将当前课表复制到「${target.name}」？目标方案的课程将被替换，名称保持不变。`)) return;
  target.courses = JSON.parse(JSON.stringify(selectedCourses));
  saveSelected();
  document.getElementById("planSaveStatus").textContent ||= `已复制到「${target.name}」。切换方案即可查看。`;
}

function initAvailabilityDropdowns() {
  const addOptions = (containerId, options, selected, summaryId, prefix) => {
    const container = document.getElementById(containerId);
    container.replaceChildren();
    const updateSummary = () => {
      const names = options.filter(option => selected.has(option.value)).map(option => option.label);
      document.getElementById(summaryId).textContent = `${prefix}：${names.length ? names.join("、") : "不限"}`;
    };
    const checkboxes = [];
    const actions = document.createElement("div");
    actions.className = "time-option-actions";
    ["全选", "清空"].forEach((text, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", `${prefix}${text}`);
      button.addEventListener("click", () => {
        selected.clear();
        if (index === 0) options.forEach(option => selected.add(option.value));
        checkboxes.forEach(checkbox => { checkbox.checked = index === 0; });
        document.getElementById("availabilityEnabled").checked = true;
        updateSummary();
        runSearch();
      });
      actions.appendChild(button);
    });
    container.appendChild(actions);
    options.forEach(option => {
      const label = document.createElement("label");
      label.className = "checkbox-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.has(option.value);
      checkboxes.push(checkbox);
      const text = document.createElement("span");
      text.textContent = option.label;
      label.appendChild(checkbox);
      label.appendChild(text);
      container.appendChild(label);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(option.value);
        else selected.delete(option.value);
        document.getElementById("availabilityEnabled").checked = true;
        updateSummary();
        runSearch();
      });
    });
    updateSummary();
  };
  addOptions("availableDaysOptions", dayOrder.map(day => ({value: day, label: dayShort[day]})), availableDays, "availableDaysSummary", "星期");
  addOptions("availablePeriodsOptions", periodGroups.map((group, index) => ({value: index, label: group.label})), availablePeriodGroups, "availablePeriodsSummary", "节次");
}

function fitsAvailability(course) {
  const parts = String(course["上课时间"] || "").split(/[；;]/).map(part => part.trim()).filter(Boolean);
  if (!parts.length) return false;
  return parts.every(part => {
    const times = parseTime(part, course["起止周"]);
    if (times.length !== 1) return false;
    const { day, start, end } = times[0];
    if (!dayOrder.includes(day) || start < 1 || end > 13 || start > end) return false;
    if (availableDays.size && !availableDays.has(day)) return false;
    for (let period = start; period <= end; period++) {
      if (availablePeriodGroups.size && ![...availablePeriodGroups].some(index => {
        const group = periodGroups[index];
        return period >= group.start && period <= group.end;
      })) return false;
    }
    return true;
  });
}

// 原生 Canvas 绘制完整课表，避免依赖外部截图服务或只截到可见区域。
async function downloadTimetableImage() {
  const button = document.getElementById("downloadImageBtn");
  button.disabled = true;
  try {
    if (document.fonts) await document.fonts.ready;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前浏览器不支持图片导出");
    const width = 1500, margin = 30, labelWidth = 80;
    const slots = buildSlots();
    const columnLayout = calculateColumnWidths(slots);
    const dayWidthTotal = columnLayout.dayWidths.reduce((sum, value) => sum + value, 0);
    const columnWidths = columnLayout.dayWidths.map(value =>
      value / dayWidthTotal * (width - margin * 2 - labelWidth));
    const columnOffsets = [];
    let nextX = margin + labelWidth;
    columnWidths.forEach(value => {
      columnOffsets.push(nextX);
      nextX += value;
    });
    const fillRoundedRect = (x, y, w, h, radius = 10) => {
      const r = Math.min(radius, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.fill();
    };
    const lineHeight = 24;
    const fontFamily = getComputedStyle(document.body).fontFamily;
    const bodyFont = `400 18px ${fontFamily}`;
    const titleFont = `700 32px ${fontFamily}`;
    const courseFont = `750 18px ${fontFamily}`;
    const teacherFont = `400 16px ${fontFamily}`;
    const wrap = (text, maxWidth, font = bodyFont) => {
      ctx.font = font;
      const lines = [];
      let line = "";
      for (const char of String(text)) {
        if (line && ctx.measureText(line + char).width > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
      lines.push(line);
      return lines;
    };
    const cells = periods.map(period => dayOrder.map((day, dayIndex) => slots[period][day].map(item => {
      const columnWidth = columnWidths[dayIndex];
      const nameLines = wrap(item.name, columnWidth - 24, courseFont);
      const teacherLines = wrap(`${item.teacher}${item.weekLabel ? ` · ${item.weekLabel}` : ""}`, columnWidth - 24, teacherFont);
      return { color: item.color, nameLineCount: nameLines.length, lines: [...nameLines, ...teacherLines] };
    })));

    const rowHeights = cells.map(row => row.every(items => items.length === 0)
      ? 36
      : Math.max(70, ...row.map(items => items.reduce((height, item) => height + item.lines.length * lineHeight + 20, 0))));
    const name = planState.plans[planState.activeIndex].name;
    const titleLines = wrap(name, width - 2 * margin, titleFont);
    const headerHeight = 75 + titleLines.length * 40;
    const notes = selectedCourses.filter(course => {
      const parts = String(course["上课时间"] || "").split(/[；;]/).filter(part => part.trim());
      return !parts.length || parts.some(part => !parseTime(part).length);
    });
    const noteLines = notes.length ? wrap(`未完整显示时段的课程：${notes.map(c => c["课程名称"]).join("、")}（请查看课程详情）`, width - 2 * margin) : [];
    const height = headerHeight + 48 + rowHeights.reduce((a, b) => a + b, 0) + 55 + noteLines.length * lineHeight;
    const scale = 2;
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#f7f2ee";
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    ctx.fillStyle = "#7a1515";
    ctx.font = titleFont;
    titleLines.forEach((line, index) => ctx.fillText(line, width / 2, 24 + index * 40));
    ctx.font = bodyFont;
    ctx.fillText(`2027 春季 · ${selectedCourses.length} 门课程 · ${getTotalCredit()} 学分`, width / 2, headerHeight - 34);
    const headers = ["节次", ...dayOrder.map(day => dayShort[day])];
    headers.forEach((label, index) => {
      const x = index ? columnOffsets[index - 1] : margin;
      const cellWidth = index ? columnWidths[index - 1] : labelWidth;
      ctx.fillStyle = "#8c1515";
      fillRoundedRect(x + 2, headerHeight, cellWidth - 4, 44);
      ctx.fillStyle = "white";
      ctx.fillText(label, x + cellWidth / 2, headerHeight + 12);
    });
    let y = headerHeight + 48;
    cells.forEach((row, index) => {
      ctx.font = bodyFont;
      ctx.fillStyle = "#74311f";
      ctx.textAlign = "center";
      ctx.fillText(`第${index + 1}节`, margin + labelWidth / 2, y + (rowHeights[index] === 36 ? 8 : 18));
      row.forEach((items, dayIndex) => {
        const x = columnOffsets[dayIndex];
        const columnWidth = columnWidths[dayIndex];
        if (items.length === 0) {
          ctx.fillStyle = "#ffffff";
          fillRoundedRect(x + 2, y, columnWidth - 4, rowHeights[index] - 4);
        }
        let itemY = y;
        // 将同一行较短课程下方的剩余空间分配给色块，填满整个单元格。
        const contentHeight = items.reduce((total, item) => total + item.lines.length * lineHeight + 16, 0);
        const gapHeight = Math.max(0, items.length - 1) * 4;
        const extraHeight = items.length
          ? Math.max(0, rowHeights[index] - 4 - contentHeight - gapHeight) / items.length
          : 0;
        items.forEach(item => {
          const itemHeight = item.lines.length * lineHeight + 16 + extraHeight;
          ctx.fillStyle = item.color;
          fillRoundedRect(x + 2, itemY, columnWidth - 4, itemHeight);
          ctx.fillStyle = "#211717";
          ctx.textAlign = "left";
          item.lines.forEach((line, lineIndex) => {
            const isName = lineIndex < item.nameLineCount;
            ctx.font = isName ? courseFont : teacherFont;
            ctx.fillStyle = isName ? "#211717" : "#6b5f5a";
            ctx.fillText(line, x + 12, itemY + 8 + lineIndex * lineHeight);
          });
          itemY += itemHeight + 4;
        });
      });
      y += rowHeights[index];
    });
    ctx.font = bodyFont;
    ctx.textAlign = "left";
    ctx.fillStyle = "#6b5f5a";
    noteLines.forEach((line, index) => ctx.fillText(line, margin, y + 12 + index * lineHeight));
    ctx.fillText("模拟排课，仅供参考；课程安排以学校教务系统为准。", margin, height - 30);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("图片生成失败，请重试");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name.replace(/[\\/:*?"<>|]/g, "_") || "课表"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    alert(`导出失败：${error.message}`);
  } finally {
    button.disabled = false;
  }
}

init();
