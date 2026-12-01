
const buildQuery = (queryParams, options = {}) => {
  const {
    searchFields = [],
    filterFields = [],
    defaultSort = "-createdAt",
  } = options;

  const {
    search,
    sort,
    page = 1,
    limit = 10,
    ...filters
  } = queryParams;

  const query = {};

  if (search && searchFields.length) {
    query.$or = searchFields.map((field) => ({
      [field]: { $regex: search, $options: "i" },
    }));
  }


  filterFields.forEach((field) => {
    if (filters[field] !== undefined) {
      query[field] = filters[field];
    }
  });

 
  const sortBy = sort || defaultSort;

  const currentPage = Math.max(1, Number(page) || 1);
  const perPage = Math.min(100, Math.max(1, Number(limit) || 10));

  return {
    query,
    sort: sortBy,
    skip: (currentPage - 1) * perPage,
    limit: perPage,
    page: currentPage,
  };
};

export const isAllowedSort = (sort, allowedFields) => {
  if (sort === undefined || sort === "") return true;
  if (typeof sort !== "string") return false;

  const field = sort.startsWith("-") ? sort.slice(1) : sort;
  return allowedFields.includes(field);
};

export const buildDateRange = (startDate, endDate) => {
  const hasStartDate = startDate !== undefined && startDate !== "";
  const hasEndDate = endDate !== undefined && endDate !== "";

  if (!hasStartDate && !hasEndDate) {
    return { range: null, error: null };
  }

  const parseDate = (value, field) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { date: null, error: `Invalid ${field}. Use YYYY-MM-DD.` };
    }

    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return { date: null, error: `Invalid ${field}. Use YYYY-MM-DD.` };
    }

    return { date, error: null };
  };

  const start = hasStartDate ? parseDate(startDate, "startDate") : null;
  const end = hasEndDate ? parseDate(endDate, "endDate") : null;

  if (start?.error) return { range: null, error: start.error };
  if (end?.error) return { range: null, error: end.error };
  if (start && end && start.date > end.date) {
    return {
      range: null,
      error: "startDate must be on or before endDate.",
    };
  }

  const range = {};
  if (start) range.$gte = start.date;
  if (end) {
    const endExclusive = new Date(end.date);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    range.$lt = endExclusive;
  }

  return { range, error: null };
};

export default buildQuery;
