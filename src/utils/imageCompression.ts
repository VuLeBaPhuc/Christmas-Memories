const MAX_DIMENSION_PX = 1200;
const MAX_DATA_URL_CHARS = 400000;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc tệp ảnh này.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Vui lòng chọn đúng định dạng tệp hình ảnh.');
  }

  const img = await loadImageElement(file);
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;

  if (!naturalWidth || !naturalHeight) {
    throw new Error('Ảnh không hợp lệ hoặc bị hỏng.');
  }

  let scale = Math.min(1, MAX_DIMENSION_PX / Math.max(naturalWidth, naturalHeight));
  let quality = 0.82;

  for (let attempt = 0; attempt < 5; attempt++) {
    const targetWidth = Math.max(240, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(240, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ xử lý nén ảnh.');
    }

    // Fill warm white backdrop in case PNG has transparency
    ctx.fillStyle = '#FFFEFB';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_DATA_URL_CHARS) {
      return dataUrl;
    }

    quality = Math.max(0.45, quality - 0.12);
    scale *= 0.82;
  }

  throw new Error('Ảnh quá lớn sau khi nén. Vui lòng chọn ảnh có độ phân giải nhỏ hơn.');
}
