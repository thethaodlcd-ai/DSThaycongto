import { useState, useEffect, useRef, useCallback } from 'react';
import { doc, setDoc, deleteDoc, onSnapshot, collection, getDocFromServer, getDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface ImageData {
  id: string;
  url: string;
  lat?: number;
  lng?: number;
  timestamp: number;
  type: 'general' | 'meter';
}

export interface CustomerFieldData {
  meterNumber: string;
  coordinates: string;
  images: ImageData[];
  constructionStatus?: 'Chờ thay' | 'Đã thay' | 'Tạm hoãn';
  meterReplacementDate?: string;
}

export interface AddImageResult {
  image: ImageData;
  verifiedFromServer: boolean;
}

const MAX_DATA_URL_LENGTH = 850_000;

export function sanitizeCustomerDocId(customerCode: string): string {
  const cleaned = String(customerCode || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-]/g, '_')
    .slice(0, 128);
  if (!cleaned || cleaned === '.' || cleaned === '..' || /^__.*__$/.test(cleaned)) {
    return cleaned ? `kh_${cleaned}`.slice(0, 128) : '';
  }
  return cleaned;
}

function encodeCanvasSafely(canvas: HTMLCanvasElement): string {
  const qualities = [0.72, 0.58, 0.44, 0.3];
  let currentCanvas = canvas;

  for (let pass = 0; pass < 3; pass++) {
    for (const q of qualities) {
      const dataUrl = currentCanvas.toDataURL('image/jpeg', q);
      if (dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length <= MAX_DATA_URL_LENGTH) {
        return dataUrl;
      }
    }
    // Scale down by 70% if still too large
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = Math.max(320, Math.round(currentCanvas.width * 0.7));
    nextCanvas.height = Math.max(240, Math.round(currentCanvas.height * 0.7));
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) break;
    nextCtx.drawImage(currentCanvas, 0, 0, nextCanvas.width, nextCanvas.height);
    currentCanvas = nextCanvas;
  }

  const fallback = currentCanvas.toDataURL('image/jpeg', 0.3);
  if (!fallback || !fallback.startsWith('data:image/')) {
    throw new Error('Không thể mã hóa dữ liệu ảnh từ canvas.');
  }
  if (fallback.length > MAX_DATA_URL_LENGTH) {
    throw new Error('Dung lượng ảnh quá lớn sau khi nén, vượt quá giới hạn lưu trữ.');
  }
  return fallback;
}

export const compressImage = (file: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => {
      reject(new Error('Không thể đọc tệp ảnh từ thiết bị.'));
    };
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result !== 'string' || !result) {
        reject(new Error('Dữ liệu ảnh trống hoặc không hợp lệ.'));
        return;
      }
      const img = new Image();
      img.onerror = () => {
        reject(new Error('Định dạng ảnh không được hỗ trợ hoặc tệp ảnh bị lỗi.'));
      };
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1024;
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;
          if (!width || !height) {
            reject(new Error('Kích thước ảnh không hợp lệ (0x0).'));
            return;
          }
          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Không thể khởi tạo bộ xử lý ảnh (Canvas 2D).'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const encoded = encodeCanvasSafely(canvas);
          resolve(encoded);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Lỗi khi nén ảnh.'));
        }
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
};

export const captureVideoFrame = (video: HTMLVideoElement): Promise<{ dataUrl: string; blob: Blob }> => {
  return new Promise((resolve, reject) => {
    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) {
        reject(new Error('Camera chưa sẵn sàng khung hình. Vui lòng thử lại sau giây lát.'));
        return;
      }

      const MAX_WIDTH = 1024;
      let width = vw;
      let height = vh;
      if (width > MAX_WIDTH) {
        height = Math.round((height * MAX_WIDTH) / width);
        width = MAX_WIDTH;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Không thể chụp khung hình từ camera (Canvas 2D).'));
        return;
      }
      ctx.drawImage(video, 0, 0, width, height);

      const dataUrl = encodeCanvasSafely(canvas);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size === 0) {
            reject(new Error('Không thể tạo dữ liệu ảnh (Blob) từ camera.'));
            return;
          }
          resolve({ dataUrl, blob });
        },
        'image/jpeg',
        0.75
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Lỗi khi chụp khung hình từ camera.'));
    }
  });
};

function mergeImageLists(legacyImages: ImageData[], subImages: ImageData[]): ImageData[] {
  const byId = new Map<string, ImageData>();
  for (const img of legacyImages) {
    if (img && img.id && img.url) byId.set(img.id, img);
  }
  for (const img of subImages) {
    if (img && img.id && img.url) byId.set(img.id, img);
  }
  return Array.from(byId.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}

export function useFieldData(customerCode: string) {
  const safeCustomerCode = sanitizeCustomerDocId(customerCode);

  const [data, setData] = useState<CustomerFieldData>({ meterNumber: '', coordinates: '', images: [] });
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const legacyImagesRef = useRef<ImageData[]>([]);
  const subImagesRef = useRef<ImageData[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    legacyImagesRef.current = [];
    subImagesRef.current = [];
    setData({ meterNumber: '', coordinates: '', images: [] });
    setDbError(null);

    if (!safeCustomerCode) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const docPath = `field_data/${safeCustomerCode}`;
    const docRef = doc(db, 'field_data', safeCustomerCode);

    const unsubDoc = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const d = docSnap.data();
          legacyImagesRef.current = Array.isArray(d.images) ? (d.images as ImageData[]) : [];
          setData({
            meterNumber: d.meterNumber || '',
            coordinates: d.coordinates || '',
            constructionStatus: d.constructionStatus || undefined,
            meterReplacementDate: d.meterReplacementDate || undefined,
            images: mergeImageLists(legacyImagesRef.current, subImagesRef.current),
          });
        } else {
          legacyImagesRef.current = [];
          setData({
            meterNumber: '',
            coordinates: '',
            constructionStatus: undefined,
            meterReplacementDate: undefined,
            images: mergeImageLists([], subImagesRef.current),
          });
        }
        setLoading(false);
      },
      (error) => {
        console.error('Error fetching field data', error);
        setDbError(`Không thể đọc dữ liệu hiện trường: ${error.message}`);
        setLoading(false);
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // Logged with full context for diagnostics
        }
      }
    );

    const imagesPath = `field_data/${safeCustomerCode}/images`;
    const unsubImages = onSnapshot(
      collection(db, 'field_data', safeCustomerCode, 'images'),
      (snapshot) => {
        subImagesRef.current = snapshot.docs.map((d) => d.data() as ImageData);
        setData((prev) => ({
          ...prev,
          images: mergeImageLists(legacyImagesRef.current, subImagesRef.current),
        }));
      },
      (error) => {
        console.error('Error fetching subcollection images', error);
        setDbError(`Không thể tải danh sách ảnh đã lưu: ${error.message}`);
        try {
          handleFirestoreError(error, OperationType.LIST, imagesPath);
        } catch {
          // Logged with full context for diagnostics
        }
      }
    );

    return () => {
      unsubDoc();
      unsubImages();
    };
  }, [safeCustomerCode]);

  const persistFields = useCallback(
    (fieldsToPersist: {
      meterNumber: string;
      coordinates: string;
      constructionStatus?: 'Chờ thay' | 'Đã thay' | 'Tạm hoãn';
      meterReplacementDate?: string;
    }) => {
      if (!safeCustomerCode) return;
      if (debounceRef.current) clearTimeout(debounceRef.current);

      debounceRef.current = setTimeout(async () => {
        const docPath = `field_data/${safeCustomerCode}`;
        try {
          const docRef = doc(db, 'field_data', safeCustomerCode);
          await setDoc(
            docRef,
            {
              meterNumber: String(fieldsToPersist.meterNumber || '').slice(0, 100),
              coordinates: String(fieldsToPersist.coordinates || '').slice(0, 100),
              constructionStatus: fieldsToPersist.constructionStatus || null,
              meterReplacementDate: fieldsToPersist.meterReplacementDate || null,
            },
            { merge: true }
          );
          setDbError(null);
        } catch (error: any) {
          console.error('Error saving data to Firestore', error);
          setDbError(`Lỗi lưu thông tin hiện trường: ${error?.message || 'Không xác định'}`);
        }
      }, 450);
    },
    [safeCustomerCode]
  );

  const saveData = useCallback(
    (newData: CustomerFieldData) => {
      if (!safeCustomerCode) return;
      setData((prev) => ({
        ...newData,
        images: prev.images, // Always preserve synced images; never overwrite from stale closure
      }));
      persistFields(newData);
    },
    [safeCustomerCode, persistFields]
  );

  const updateFields = useCallback(
    (patch: Partial<Omit<CustomerFieldData, 'images'>>) => {
      if (!safeCustomerCode) return;
      setData((prev) => {
        const next: CustomerFieldData = {
          ...prev,
          ...patch,
        };
        persistFields(next);
        return next;
      });
    },
    [safeCustomerCode, persistFields]
  );

  const addImage = useCallback(
    async (img: ImageData): Promise<AddImageResult> => {
      if (!safeCustomerCode) {
        throw new Error('Thiếu mã khách hàng hợp lệ để lưu ảnh.');
      }

      const safeImgId = String(img.id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
        .replace(/[^a-zA-Z0-9_\-]/g, '_')
        .slice(0, 128);

      if (!img.url || !img.url.startsWith('data:image/')) {
        throw new Error('Dữ liệu ảnh không hợp lệ (thiếu nội dung Base64).');
      }

      // Build clean Firestore payload without undefined values
      const cleanImg: ImageData = {
        id: safeImgId,
        url: img.url,
        timestamp: typeof img.timestamp === 'number' && img.timestamp > 0 ? img.timestamp : Date.now(),
        type: img.type === 'meter' ? 'meter' : 'general',
      };

      if (typeof img.lat === 'number' && Number.isFinite(img.lat) && img.lat >= -90 && img.lat <= 90) {
        cleanImg.lat = img.lat;
      }
      if (typeof img.lng === 'number' && Number.isFinite(img.lng) && img.lng >= -180 && img.lng <= 180) {
        cleanImg.lng = img.lng;
      }

      const imgPath = `field_data/${safeCustomerCode}/images/${cleanImg.id}`;
      const imgDoc = doc(db, 'field_data', safeCustomerCode, 'images', cleanImg.id);

      try {
        await setDoc(imgDoc, cleanImg);
      } catch (error: any) {
        const message = error?.message || 'Không thể ghi ảnh vào cơ sở dữ liệu.';
        setDbError(`Lưu ảnh thất bại: ${message}`);
        handleFirestoreError(error, OperationType.WRITE, imgPath);
      }

      // Verify the image actually exists by reading back from Firestore
      let verifiedFromServer = false;
      try {
        const serverSnap = await getDocFromServer(imgDoc);
        if (!serverSnap.exists()) {
          throw new Error('Đã gửi yêu cầu lưu nhưng không đọc lại được ảnh từ máy chủ.');
        }
        verifiedFromServer = true;
      } catch (verifyErr: any) {
        // If device is offline, confirm it exists in local Firestore cache so it syncs when online
        if (
          verifyErr?.code === 'unavailable' ||
          String(verifyErr?.message || '').toLowerCase().includes('offline')
        ) {
          const localSnap = await getDoc(imgDoc);
          if (!localSnap.exists()) {
            throw new Error('Không tìm thấy ảnh trong bộ nhớ lưu trữ cục bộ sau khi lưu.');
          }
          verifiedFromServer = false;
        } else {
          const message = verifyErr?.message || 'Lỗi xác nhận đọc lại ảnh sau khi lưu.';
          setDbError(`Xác nhận lưu ảnh thất bại: ${message}`);
          throw verifyErr;
        }
      }

      // Update local state immediately
      subImagesRef.current = [
        ...subImagesRef.current.filter((x) => x.id !== cleanImg.id),
        cleanImg,
      ];
      setData((prev) => ({
        ...prev,
        images: mergeImageLists(legacyImagesRef.current, subImagesRef.current),
      }));
      setDbError(null);

      return { image: cleanImg, verifiedFromServer };
    },
    [safeCustomerCode]
  );

  const removeImage = useCallback(
    async (id: string) => {
      if (!safeCustomerCode) return;

      const prevSub = subImagesRef.current;
      const prevLegacy = legacyImagesRef.current;

      subImagesRef.current = prevSub.filter((x) => x.id !== id);
      legacyImagesRef.current = prevLegacy.filter((x) => x.id !== id);

      setData((prev) => ({
        ...prev,
        images: mergeImageLists(legacyImagesRef.current, subImagesRef.current),
      }));

      const imgPath = `field_data/${safeCustomerCode}/images/${id}`;
      try {
        const imgDoc = doc(db, 'field_data', safeCustomerCode, 'images', id);
        await deleteDoc(imgDoc);
      } catch (error: any) {
        console.error('Error deleting image from subcollection', error);
        subImagesRef.current = prevSub;
        legacyImagesRef.current = prevLegacy;
        setData((prev) => ({
          ...prev,
          images: mergeImageLists(prevLegacy, prevSub),
        }));
        setDbError(`Không thể xóa ảnh: ${error?.message || 'Lỗi không xác định'}`);
        throw error;
      }

      if (prevLegacy.some((x) => x.id === id)) {
        try {
          const docRef = doc(db, 'field_data', safeCustomerCode);
          await setDoc(docRef, { images: prevLegacy.filter((x) => x.id !== id) }, { merge: true });
        } catch (e) {
          console.error('Error cleaning legacy image entry', e);
        }
      }
    },
    [safeCustomerCode]
  );

  return { data, saveData, updateFields, loading, dbError, addImage, removeImage };
}
