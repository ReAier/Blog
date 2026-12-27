const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
const shortDate = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' });

export const formatPostDate = date.format;
export const formatArchiveDate = shortDate.format;
