import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Camera, MapPin, Hash, Trash2, Tag, Crosshair, CheckCircle2, AlertCircle, X, Upload, RefreshCw, Download } from 'lucide-react';
import { useFieldData, compressImage, captureVideoFrame, ImageData as FieldImage } from '../hooks/useFieldData';
import { twMerge } from 'tailwind-merge';

interface FeedbackState {
  type: 'success' | 'error' | 'info';
  message: string;
}

export function FieldWorkSection({ customerCode }: { customerCode: string }) {
  const { data, saveData, updateFields, loading, dbError, addImage, removeImage } = useFieldData(customerCode);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [uploadType, setUploadType] = useState<'general' | 'meter'>('general');
  const uploadTypeRef = useRef<'general' | 'meter'>('general');
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Live camera modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'ready' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [sessionSavedCount, setSessionSavedCount] = useState(0);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Also stop camera stream if customer changes
  useEffect(() => {
    setFeedback(null);
    if (cameraOpen) {
      stopCameraStream();
      setCameraOpen(false);
      setCameraStatus('idle');
    }
  }, [customerCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const getOptionalLocation = async (): Promise<{ lat?: number; lng?: number }> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return {};
    }
    try {
      setIsGettingLocation(true);
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 3000,
          maximumAge: 60000,
          enableHighAccuracy: false,
        });
      });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
    } catch (err) {
      console.warn('Could not get location', err);
      return {};
    } finally {
      setIsGettingLocation(false);
    }
  };

  const formatErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Lỗi không xác định');
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error) {
        if (String(parsed.error).includes('permission-denied') || String(parsed.error).includes('PERMISSION_DENIED')) {
          return 'Không có quyền ghi dữ liệu vào hệ thống (permission-denied). Vui lòng kiểm tra cấu hình hoặc kết nối lại.';
        }
        return `Lỗi lưu cơ sở dữ liệu: ${parsed.error}`;
      }
    } catch {
      // Not JSON error string
    }
    if (raw.includes('permission-denied') || raw.includes('PERMISSION_DENIED')) {
      return 'Không có quyền lưu ảnh vào cơ sở dữ liệu (permission-denied).';
    }
    return raw;
  };

  const handleCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    // Copy FileList synchronously and reset input immediately so consecutive captures always fire onChange
    const files: File[] = Array.from(fileList);
    e.target.value = '';

    const activeType = uploadTypeRef.current;
    setIsUploading(true);
    setFeedback(null);

    const { lat, lng } = await getOptionalLocation();
    let savedCount = 0;
    let verifiedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const compressedUrl = await compressImage(file);
        const newImg = {
          id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          url: compressedUrl,
          ...(typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : {}),
          timestamp: Date.now() + i,
          type: activeType,
        };

        const result = await addImage(newImg);
        savedCount++;
        if (result.verifiedFromServer) verifiedCount++;

        if (!data.coordinates && typeof lat === 'number' && typeof lng === 'number') {
          updateFields({ coordinates: `${lat.toFixed(6)}, ${lng.toFixed(6)}` });
        }
      } catch (err) {
        console.error('Failed to process/save image:', file.name, err);
        errors.push(`${file.name}: ${formatErrorMessage(err)}`);
      }
    }

    setIsUploading(false);

    if (savedCount > 0 && errors.length === 0) {
      if (cameraOpen) {
        setSessionSavedCount((c) => c + savedCount);
      }
      setFeedback({
        type: 'success',
        message:
          verifiedCount === savedCount
            ? `Đã lưu và xác nhận ${savedCount} ảnh trên hệ thống thành công.`
            : `Đã lưu ${savedCount} ảnh vào bộ nhớ cục bộ (sẽ đồng bộ khi có mạng).`,
      });
    } else if (savedCount > 0 && errors.length > 0) {
      setFeedback({
        type: 'error',
        message: `Đã lưu ${savedCount} ảnh, nhưng có ${errors.length} ảnh lỗi: ${errors[0]}`,
      });
    } else if (errors.length > 0) {
      setFeedback({
        type: 'error',
        message: `Lưu ảnh thất bại: ${errors[0]}`,
      });
    }
  };

  const startCamera = useCallback(
    async (targetType: 'general' | 'meter') => {
      uploadTypeRef.current = targetType;
      setUploadType(targetType);
      setCameraOpen(true);
      setCameraStatus('requesting');
      setCameraError(null);
      setSessionSavedCount(0);
      setFeedback(null);

      stopCameraStream();

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setCameraError(
          'Trình duyệt hoặc khung xem hiện tại không hỗ trợ API camera trực tiếp. Bạn có thể chọn ảnh trực tiếp từ thiết bị bên dưới.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch (firstErr: any) {
          if (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw firstErr;
          }
        }

        streamRef.current = stream;
        setCameraStatus('ready');

        // Attach stream on next tick once <video> is mounted
        requestAnimationFrame(() => {
          if (videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => {});
          }
        });
      } catch (err: any) {
        console.error('Camera access error:', err);
        setCameraStatus('error');
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Quyền truy cập camera bị từ chối. Vui lòng cấp quyền Camera trong trình duyệt hoặc chọn ảnh từ thiết bị.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Không tìm thấy thiết bị camera khả dụng. Bạn có thể chọn tệp ảnh từ thiết bị để tải lên.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            'Camera đang bận hoặc bị ứng dụng khác chiếm dụng. Hãy đóng ứng dụng khác rồi thử lại.'
          );
        } else {
          setCameraError(
            `Không thể mở camera (${err?.message || 'Lỗi thiết bị'}). Vui lòng thử lại hoặc chọn ảnh từ thiết bị.`
          );
        }
      }
    },
    [stopCameraStream]
  );

  // Ensure video srcObject stays bound when cameraStatus transitions to ready
  useEffect(() => {
    if (cameraOpen && cameraStatus === 'ready' && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        videoRef.current.play().catch(() => {});
      }
    }
  }, [cameraOpen, cameraStatus]);

  const handleCloseCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraStatus('idle');
    setCameraError(null);
  };

  const handleSnapAndSave = async () => {
    if (!videoRef.current || isUploading || cameraStatus !== 'ready') return;

    setIsUploading(true);
    setFeedback(null);

    try {
      const { dataUrl } = await captureVideoFrame(videoRef.current);
      const { lat, lng } = await getOptionalLocation();
      const newImg = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        url: dataUrl,
        ...(typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : {}),
        timestamp: Date.now(),
        type: uploadTypeRef.current,
      };

      const result = await addImage(newImg);

      if (!data.coordinates && typeof lat === 'number' && typeof lng === 'number') {
        updateFields({ coordinates: `${lat.toFixed(6)}, ${lng.toFixed(6)}` });
      }

      setSessionSavedCount((c) => c + 1);
      setFeedback({
        type: 'success',
        message: result.verifiedFromServer
          ? 'Đã chụp, lưu và xác nhận ảnh trên hệ thống thành công.'
          : 'Đã chụp và lưu ảnh vào bộ nhớ cục bộ (đang chờ đồng bộ).',
      });
    } catch (err) {
      console.error('Error snapping/saving photo:', err);
      setFeedback({
        type: 'error',
        message: `Chụp/lưu ảnh thất bại: ${formatErrorMessage(err)}`,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = async (id: string) => {
    try {
      await removeImage(id);
      setFeedback({
        type: 'info',
        message: 'Đã xóa ảnh khỏi hệ thống.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: `Xóa ảnh thất bại: ${formatErrorMessage(err)}`,
      });
    }
  };

  const imageToBlobAndExt = async (url: string): Promise<{ blob: Blob; ext: string }> => {
    const extFromMime = (mime: string) => {
      const m = mime.toLowerCase();
      if (m.includes('png')) return 'png';
      if (m.includes('webp')) return 'webp';
      return 'jpg';
    };

    if (url.startsWith('data:')) {
      const commaIdx = url.indexOf(',');
      if (commaIdx === -1) {
        throw new Error('Dữ liệu hình ảnh không hợp lệ.');
      }
      const header = url.slice(0, commaIdx);
      const body = url.slice(commaIdx + 1);
      const mime = header.match(/data:([^;,]+)/)?.[1] || 'image/jpeg';

      if (header.includes(';base64')) {
        const binaryStr = atob(body);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        return { blob: new Blob([bytes], { type: mime }), ext: extFromMime(mime) };
      }

      const decoded = decodeURIComponent(body);
      return { blob: new Blob([decoded], { type: mime }), ext: extFromMime(mime) };
    }

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Không thể tải dữ liệu ảnh (${res.status}).`);
    }
    const blob = await res.blob();
    return { blob, ext: extFromMime(blob.type || 'image/jpeg') };
  };

  const triggerDownloadBlob = (blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  };

  const buildImageFilename = (img: FieldImage, index: number, ext: string) => {
    const safeCode = String(customerCode || 'KhachHang').replace(/[\/\\?%*:|"<>]/g, '-');
    const typeLabel = img.type === 'meter' ? 'CongTo' : 'AnhChung';
    const d = new Date(img.timestamp || Date.now());
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    return `${safeCode}_${typeLabel}_${dateStr}_${index + 1}.${ext}`;
  };

  const handleExportSingleImage = async (img: FieldImage, index: number) => {
    setFeedback(null);
    try {
      const { blob, ext } = await imageToBlobAndExt(img.url);
      const filename = buildImageFilename(img, index, ext);
      triggerDownloadBlob(blob, filename);
      setFeedback({
        type: 'success',
        message: `Đã tải xuống hình ảnh ${filename}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: `Xuất hình ảnh thất bại: ${formatErrorMessage(err)}`,
      });
    }
  };

  const handleExportAllImages = async () => {
    if (data.images.length === 0) {
      setFeedback({
        type: 'info',
        message: 'Chưa có hình ảnh nào để xuất về máy.',
      });
      return;
    }

    setIsExporting(true);
    setFeedback(null);
    let exportedCount = 0;

    try {
      for (let i = 0; i < data.images.length; i++) {
        const img = data.images[i];
        const { blob, ext } = await imageToBlobAndExt(img.url);
        const filename = buildImageFilename(img, i, ext);
        triggerDownloadBlob(blob, filename);
        exportedCount++;
        if (i < data.images.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      setFeedback({
        type: 'success',
        message: `Đã xuất ${exportedCount} hình ảnh về máy thành công.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: `Xuất hình ảnh thất bại: ${formatErrorMessage(err)}`,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const updateCoordinatesFromLocation = async () => {
    setIsGettingLocation(true);
    setFeedback(null);
    try {
      if (!navigator.geolocation) {
        throw new Error('Trình duyệt không hỗ trợ định vị GPS.');
      }
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
      });
      updateFields({
        coordinates: `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`,
      });
      setFeedback({
        type: 'success',
        message: 'Đã cập nhật tọa độ GPS hiện tại.',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Không thể tự động lấy được vị trí. Hãy kiểm tra lại quyền Location của trình duyệt.',
      });
    }
    setIsGettingLocation(false);
  };

  if (loading) return <div className="animate-pulse h-32 bg-slate-100 rounded-xl mt-6"></div>;

  return (
    <div className="mt-8 border-t border-slate-200 pt-8">
      <div className="flex items-center gap-2 mb-4">
        <Camera className="w-5 h-5 text-indigo-600" />
        <h3 className="text-lg font-black text-slate-900">Khảo Sát Hiện Trường</h3>
      </div>

      <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 space-y-6">
        {(feedback || dbError) && (
          <div
            role="status"
            className={twMerge(
              'flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold',
              (feedback?.type === 'error' || (!feedback && dbError))
                ? 'bg-red-50 border-red-200 text-red-700'
                : feedback?.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-700'
            )}
          >
            <div className="flex items-start gap-2">
              {feedback?.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback?.message || dbError}</span>
            </div>
            {feedback && (
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="p-0.5 rounded hover:bg-black/5 shrink-0"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Tọa độ */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1">
              <MapPin className="w-3 h-3" /> Tọa độ hiện trường
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="VD: 10.762622, 106.660172"
                value={data.coordinates || ''}
                onChange={(e) => saveData({ ...data, coordinates: e.target.value })}
                className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
              <button
                type="button"
                onClick={updateCoordinatesFromLocation}
                disabled={isGettingLocation}
                className="px-3 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors flex items-center justify-center shrink-0"
                title="Lấy tọa độ hiện tại"
              >
                <Crosshair className={twMerge('w-4 h-4', isGettingLocation && 'animate-spin')} />
              </button>
            </div>
          </div>

          {/* Số công tơ treo */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1">
              <Hash className="w-3 h-3" /> Số công tơ treo
            </label>
            <input
              type="text"
              placeholder="Nhập số công tơ..."
              value={data.meterNumber || ''}
              onChange={(e) => saveData({ ...data, meterNumber: e.target.value })}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 bg-white font-mono font-bold"
            />
          </div>

          {/* Trạng thái thi công */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1">
              Cập nhật trạng thái thi công
            </label>
            <select
              value={data.constructionStatus || ''}
              onChange={(e) => saveData({ ...data, constructionStatus: e.target.value as any })}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            >
              <option value="">-- Chọn trạng thái --</option>
              <option value="Chờ thay">Chờ thay</option>
              <option value="Đã thay">Đã thay</option>
              <option value="Tạm hoãn">Tạm hoãn</option>
            </select>
          </div>

          {/* Ngày thay công tơ */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1">
              Ngày thay công tơ
            </label>
            <input
              type="date"
              value={data.meterReplacementDate || ''}
              onChange={(e) => saveData({ ...data, meterReplacementDate: e.target.value })}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 bg-white leading-[1.35]"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap gap-3">
          <input
            type="file"
            accept="image/*"
            multiple
            ref={fileInputRef}
            className="hidden"
            onChange={handleCapture}
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => {
              uploadTypeRef.current = 'general';
              setUploadType('general');
              fileInputRef.current?.click();
            }}
            className={twMerge(
              'flex flex-1 items-center justify-center gap-2 bg-white border border-slate-200 text-slate-700 font-bold py-2.5 px-4 rounded-xl shadow-sm transition-colors',
              isUploading ? 'opacity-50 cursor-not-allowed' : 'hover:border-indigo-300 hover:text-indigo-600'
            )}
          >
            <Camera className={twMerge('w-4 h-4', isUploading && 'animate-pulse')} />{' '}
            {isUploading ? 'Đang xử lý...' : 'Thêm ảnh chung'}
          </button>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => startCamera('meter')}
            className={twMerge(
              'flex flex-1 min-w-[160px] items-center justify-center gap-2 bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold py-2.5 px-4 rounded-xl shadow-sm transition-colors',
              isUploading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-indigo-100'
            )}
          >
            <Tag className={twMerge('w-4 h-4', isUploading && 'animate-pulse')} />{' '}
            {isUploading ? 'Đang xử lý...' : 'Chụp ảnh công tơ'}
          </button>
          <button
            type="button"
            disabled={data.images.length === 0 || isUploading || isExporting}
            onClick={handleExportAllImages}
            className={twMerge(
              'flex flex-1 min-w-[160px] items-center justify-center gap-2 bg-emerald-600 border border-emerald-600 text-white font-bold py-2.5 px-4 rounded-xl shadow-sm transition-colors',
              data.images.length === 0 || isUploading || isExporting
                ? 'opacity-50 cursor-not-allowed'
                : 'hover:bg-emerald-700'
            )}
            title={data.images.length === 0 ? 'Chưa có ảnh để xuất' : `Tải toàn bộ ${data.images.length} hình ảnh về máy`}
          >
            <Download className={twMerge('w-4 h-4', isExporting && 'animate-bounce')} />{' '}
            {isExporting
              ? 'Đang xuất ảnh...'
              : data.images.length > 0
                ? `Xuất hình ảnh (${data.images.length})`
                : 'Xuất hình ảnh'}
          </button>
        </div>

        {/* Camera Modal */}
        {cameraOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-600" />
                  <h4 className="text-sm font-black text-slate-900">Chụp ảnh hiện trường</h4>
                  {sessionSavedCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                      Đã lưu {sessionSavedCount} ảnh
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCloseCamera}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
                  aria-label="Đóng camera"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      uploadTypeRef.current = 'meter';
                      setUploadType('meter');
                    }}
                    className={twMerge(
                      'flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-colors',
                      uploadType === 'meter'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    Ảnh công tơ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      uploadTypeRef.current = 'general';
                      setUploadType('general');
                    }}
                    className={twMerge(
                      'flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-colors',
                      uploadType === 'general'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    Ảnh chung
                  </button>
                </div>

                {feedback && (
                  <div
                    className={twMerge(
                      'px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2',
                      feedback.type === 'error'
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : feedback.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    )}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}

                <div className="relative aspect-[4/3] bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center">
                  {cameraStatus === 'requesting' && (
                    <div className="text-center text-white/80 space-y-2 px-4">
                      <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto" />
                      <p className="text-xs font-medium">Đang xin quyền và khởi động camera...</p>
                    </div>
                  )}

                  {cameraStatus === 'error' && (
                    <div className="text-center text-white/90 space-y-3 px-6">
                      <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                      <p className="text-xs leading-relaxed">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => startCamera(uploadType)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Thử mở lại camera</span>
                      </button>
                    </div>
                  )}

                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={twMerge(
                      'w-full h-full object-cover',
                      cameraStatus === 'ready' ? 'block' : 'hidden'
                    )}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={cameraStatus !== 'ready' || isUploading}
                    onClick={handleSnapAndSave}
                    className={twMerge(
                      'flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold text-white shadow-sm transition-colors',
                      cameraStatus === 'ready' && !isUploading
                        ? 'bg-indigo-600 hover:bg-indigo-700'
                        : 'bg-slate-300 cursor-not-allowed'
                    )}
                  >
                    <Camera className="w-4 h-4" />
                    <span>{isUploading ? 'Đang lưu ảnh...' : 'Chụp & Lưu ảnh'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Chọn tệp ảnh</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Image Grid */}
        {data.images.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-semibold">
              <span>
                Hình ảnh đã lưu: <strong className="text-slate-900">{data.images.length}</strong> ảnh
                {' '}(Ảnh chung: {data.images.filter((i) => i.type !== 'meter').length} • Công tơ: {data.images.filter((i) => i.type === 'meter').length})
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {data.images.map((img, index) => (
                <div key={img.id} className="relative group rounded-xl overflow-hidden border border-slate-200 bg-white shadow-sm">
                  <div className="aspect-square bg-slate-100">
                    <img src={img.url} alt="Field" className="w-full h-full object-cover" />
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
                  <div className="absolute top-2 left-2 flex gap-1">
                    {img.type === 'meter' ? (
                      <span className="bg-indigo-500 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                        Công tơ
                      </span>
                    ) : (
                      <span className="bg-slate-700/80 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                        Ảnh chung
                      </span>
                    )}
                  </div>
                  <div className="absolute top-2 right-2 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => handleExportSingleImage(img, index)}
                      className="p-1.5 bg-emerald-600 text-white rounded-lg shadow-sm hover:bg-emerald-700"
                      title="Tải ảnh này về máy"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(img.id)}
                      className="p-1.5 bg-red-500 text-white rounded-lg shadow-sm hover:bg-red-600"
                      title="Xóa ảnh"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  {typeof img.lat === 'number' && typeof img.lng === 'number' && (
                    <div className="absolute bottom-2 left-2 right-2 text-[9px] text-white/90 font-mono flex items-center gap-1 drop-shadow-md">
                      <MapPin className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">
                        {img.lat.toFixed(4)}, {img.lng.toFixed(4)}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
