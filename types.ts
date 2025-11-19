export interface Photo {
  id: string;
  dataUrl: string; // Base64 string
  category: string;
  description: string;
  timestamp: number;
}

export interface GroupedPhotos {
  [date: string]: Photo[];
}

export enum AppStatus {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  ERROR = 'ERROR',
}

// Predefined categories for the AI to choose from (Internal Keys)
export const CATEGORIES = [
  "All",
  "People",
  "Food",
  "Nature",
  "Animals",
  "Urban",
  "Documents",
  "Vehicles",
  "Others"
];

// Display Labels in Chinese
export const CATEGORY_LABELS: Record<string, string> = {
  "All": "全部",
  "People": "人物",
  "Food": "美食",
  "Nature": "自然",
  "Animals": "动物",
  "Urban": "城市",
  "Documents": "文档",
  "Vehicles": "车辆",
  "Others": "其他"
};