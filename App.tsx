import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Photo, GroupedPhotos, AppStatus, CATEGORY_LABELS } from './types';
import { analyzeImage } from './services/geminiService';
import { storageService } from './services/storage';
import { Loader2, UploadCloud, Check } from './components/Icons';
import UploadButton from './components/UploadButton';
import PhotoDetail from './components/PhotoDetail';
import CategoryFilter from './components/CategoryFilter';

// Polyfill for UUID to prevent crashes in insecure contexts
const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
};

// Helper to convert file to Base64
const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

// Simulated WeChat Capsule Button
const WeChatCapsule = ({ onMenu, onClose }: { onMenu: () => void, onClose: () => void }) => (
  <div className="flex items-center bg-white/60 border border-gray-300/50 rounded-full px-3 py-1.5 gap-3 h-8 shadow-sm backdrop-blur-md">
    <button onClick={onMenu} className="w-6 h-full flex gap-[2px] items-center justify-center hover:opacity-60 active:scale-90 transition-all">
      <div className="w-1 h-1 bg-black rounded-full"></div>
      <div className="w-1.5 h-1 bg-black rounded-full"></div>
      <div className="w-1 h-1 bg-black rounded-full"></div>
    </button>
    <div className="w-[1px] h-4 bg-gray-300"></div>
    <button onClick={onClose} className="w-6 h-full flex items-center justify-center hover:opacity-60 active:scale-90 transition-all">
      <div className="w-4 h-4 border-[1.5px] border-black rounded-full relative">
         <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-black rounded-full"></div>
      </div>
    </button>
  </div>
);

const App: React.FC = () => {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Drag counter to fix flickering overlay issues
  const dragCounter = useRef(0);

  // Load photos from IndexedDB on mount
  useEffect(() => {
    const loadPhotos = async () => {
      try {
        const loadedPhotos = await storageService.getAllPhotos();
        // Sort by timestamp descending
        loadedPhotos.sort((a, b) => b.timestamp - a.timestamp);
        setPhotos(loadedPhotos);
      } catch (e) {
        console.error("Failed to load photos from DB", e);
      }
    };
    loadPhotos();
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2000);
  };

  const handleShareUrl = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url).then(() => {
      showToast("网址已复制");
    }).catch(() => {
      showToast("复制失败");
    });
  };

  const handleReload = () => {
    window.location.reload();
  };

  const processBatch = async (files: File[]) => {
    const BATCH_SIZE = 3; // Limit concurrent requests
    const totalFiles = files.length;
    let completed = 0;

    setStatus(AppStatus.PROCESSING);
    setPendingCount(totalFiles);
    setProcessedCount(0);

    // Process in chunks to avoid freezing browser or hitting rate limits
    for (let i = 0; i < totalFiles; i += BATCH_SIZE) {
      const chunk = files.slice(i, i + BATCH_SIZE);
      
      const chunkResults = await Promise.all(chunk.map(async (file) => {
        try {
          const base64 = await fileToBase64(file);
          // 1. Get AI Analysis
          const analysis = await analyzeImage(base64);
          
          // 2. Create Photo Object
          const newPhoto: Photo = {
            id: generateId(),
            dataUrl: base64,
            category: analysis.category,
            description: analysis.description,
            timestamp: file.lastModified || Date.now(),
          };

          // 3. Save directly to IndexedDB
          await storageService.savePhoto(newPhoto);
          
          return newPhoto;
        } catch (error) {
          console.error(`Failed to process file ${file.name}`, error);
          return null;
        }
      }));

      // Update state incrementally
      const successfulPhotos = chunkResults.filter((p): p is Photo => p !== null);
      if (successfulPhotos.length > 0) {
        setPhotos(prev => [...successfulPhotos, ...prev]);
      }

      completed += chunk.length;
      setProcessedCount(Math.min(completed, totalFiles));
      
      // Small delay to yield to main thread for UI updates
      await new Promise(r => setTimeout(r, 50));
    }

    setStatus(AppStatus.IDLE);
    setPendingCount(0);
    setProcessedCount(0);
    showToast(`成功导入 ${totalFiles} 张照片`);
  };

  const handleFilesUpload = async (files: File[]) => {
    const validFiles = files.filter(f => f.type.startsWith('image/'));
    
    if (validFiles.length === 0) {
      if (files.length > 0) alert('请上传图片文件');
      return;
    }

    try {
      await processBatch(validFiles);
    } catch (error) {
      console.error("Upload process failed", error);
      setStatus(AppStatus.ERROR);
      setTimeout(() => setStatus(AppStatus.IDLE), 3000);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await storageService.deletePhoto(id);
      setPhotos(prev => prev.filter(p => p.id !== id));
      setSelectedPhoto(null);
      showToast("照片已删除");
    } catch (error) {
      console.error("Failed to delete photo", error);
      alert("删除失败，请重试");
    }
  };

  // Robust Drag and Drop Handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      await handleFilesUpload(Array.from(files));
    }
  };

  // Filter and Group Photos by Date
  const groupedPhotos = useMemo(() => {
    const filtered = photos.filter(p => 
      selectedCategory === "All" || p.category === selectedCategory
    );

    const groups: GroupedPhotos = {};
    
    filtered.forEach(photo => {
      const dateObj = new Date(photo.timestamp);
      const today = new Date();
      
      let dateKey = dateObj.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
      
      if (dateObj.toDateString() === today.toDateString()) {
        dateKey = "今天";
      } else {
         dateKey = `${dateObj.getFullYear()}年${dateObj.getMonth() + 1}月${dateObj.getDate()}日`;
      }

      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(photo);
    });

    const sortedKeys = Object.keys(groups).sort((a, b) => {
       if (a === "今天") return -1;
       if (b === "今天") return 1;
       if (!groups[a]?.[0] || !groups[b]?.[0]) return 0;
       
       const tsA = groups[a][0].timestamp;
       const tsB = groups[b][0].timestamp;
       return tsB - tsA;
    });

    return { groups, sortedKeys };
  }, [photos, selectedCategory]);

  return (
    <div 
      className="min-h-screen bg-[#EDEDED] pb-20 font-sans relative"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Simulated WeChat Header */}
      <header className="sticky top-0 z-40 bg-[#EDEDED] pt-12 pb-3 px-4">
        <div className="flex items-center justify-between relative">
          <div className="flex items-center font-medium text-slate-900 text-lg absolute left-1/2 -translate-x-1/2">
            智能图库
          </div>
          <div className="w-20"></div>
          <WeChatCapsule onMenu={handleShareUrl} onClose={handleReload} />
        </div>
      </header>

      {/* Category Filter */}
      <div className="max-w-2xl mx-auto relative z-30">
        <CategoryFilter 
          selectedCategory={selectedCategory} 
          onSelectCategory={setSelectedCategory} 
        />

        {/* Main Content */}
        <main className="px-3 pt-2">
          {/* Empty State */}
          {photos.length === 0 && status !== AppStatus.PROCESSING && (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400">
              <div className="bg-white p-6 rounded-full mb-4 shadow-sm">
                <UploadCloud size={48} className="text-slate-300" />
              </div>
              <h2 className="text-lg font-semibold text-slate-600">暂无照片</h2>
              <p className="text-sm text-slate-400 max-w-xs text-center mt-2">
                点击按钮或将照片拖拽至此处，AI 将自动为您分类
              </p>
            </div>
          )}

          {/* Processing State - WeUI Style Toast */}
          {status === AppStatus.PROCESSING && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-transparent">
              <div className="bg-[#4c4c4c]/90 backdrop-blur-sm text-white rounded-lg px-8 py-6 flex flex-col items-center shadow-xl min-w-[160px]">
                <Loader2 className="animate-spin text-white mb-3" size={36} />
                <p className="text-sm font-medium">
                  正在识别 {pendingCount} 张照片
                </p>
                <p className="text-xs text-white/70 mt-1">
                  已完成 {processedCount} / {pendingCount}
                </p>
              </div>
            </div>
          )}

          {/* Success/Info Toast */}
          {toastMessage && (
             <div className="fixed inset-0 z-[70] flex items-center justify-center bg-transparent pointer-events-none">
              <div className="bg-[#4c4c4c]/90 backdrop-blur-sm text-white rounded-lg px-6 py-3 flex items-center shadow-xl animate-in fade-in zoom-in duration-200">
                <Check size={18} className="mr-2 text-[#07C160]" />
                <p className="text-sm font-medium">{toastMessage}</p>
              </div>
            </div>
          )}

          {/* Photo Grid */}
          <div className="space-y-6 pb-12">
            {groupedPhotos.sortedKeys.map(dateKey => (
              <div key={dateKey} className="space-y-2">
                <div className="flex items-center px-1">
                   <h3 className="text-sm font-bold text-slate-800">
                     {dateKey}
                   </h3>
                </div>
                
                <div className="grid grid-cols-3 gap-1">
                  {groupedPhotos.groups[dateKey].map(photo => (
                    <div 
                      key={photo.id}
                      onClick={() => setSelectedPhoto(photo)}
                      className="aspect-square relative group overflow-hidden bg-gray-200 cursor-pointer"
                    >
                      <img 
                        src={photo.dataUrl} 
                        alt={photo.description}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      <div className="absolute bottom-0 right-0 bg-black/50 px-1.5 py-0.5 backdrop-blur-[2px]">
                         <p className="text-white text-[10px]">
                            {CATEGORY_LABELS[photo.category]}
                         </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </main>
      </div>

      {/* Floating Action Button */}
      <UploadButton 
        onFilesSelected={handleFilesUpload} 
        disabled={status === AppStatus.PROCESSING} 
      />

      {/* Fullscreen Detail View */}
      <PhotoDetail 
        photo={selectedPhoto} 
        onClose={() => setSelectedPhoto(null)} 
        onDelete={handleDelete}
      />

      {/* Drag and Drop Overlay */}
      {isDragging && (
        <div 
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-200 pointer-events-none"
        >
          <div className="w-[85%] max-w-md aspect-square border-4 border-dashed border-[#07C160] rounded-[32px] flex flex-col items-center justify-center bg-white/5">
             <UploadCloud size={80} className="text-[#07C160] mb-6 animate-bounce" />
             <h3 className="text-2xl font-bold text-white mb-2">松手批量识别</h3>
             <p className="text-white/60 text-center px-6">
               AI 将自动分析多张照片并整理归类
             </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;