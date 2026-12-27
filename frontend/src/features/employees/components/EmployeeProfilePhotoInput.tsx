import { useEffect, useState } from "react";
import { prepareImageForUpload } from "@/features/jobs/utils/imagePreparation";
import EmployeeAvatar from "./EmployeeAvatar";

export default function EmployeeProfilePhotoInput({
  name,
  avatarUrl,
  photo,
  onPhotoChange,
  onRemove,
  disabled = false,
}: {
  name: string;
  avatarUrl?: string | null;
  photo: File | null;
  onPhotoChange: (photo: File | null) => void;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!photo) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const choosePhoto = async (file?: File) => {
    if (!file) return;
    setError("");
    setPreparing(true);
    try {
      const prepared = await prepareImageForUpload(file);
      onPhotoChange(prepared);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The selected photo could not be prepared.",
      );
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <span className="relative">
        <EmployeeAvatar name={name} avatarUrl={avatarUrl} className="size-20 text-xl" />
        {previewUrl && (
          <img
            src={previewUrl}
            alt=""
            className="absolute inset-0 size-20 rounded-full object-cover"
          />
        )}
      </span>
      <div className="space-y-2">
        <label className="block text-sm font-medium">
          Employee profile photo
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            disabled={disabled || preparing}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void choosePhoto(file);
            }}
            className="mt-2 block w-full max-w-sm text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          JPEG, PNG, or WebP. Large photos are prepared before upload.
        </p>
        {preparing && (
          <p className="text-sm text-muted-foreground" role="status">
            Preparing photo...
          </p>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        {photo && (
          <button
            type="button"
            disabled={disabled || preparing}
            onClick={() => onPhotoChange(null)}
            className="text-sm underline underline-offset-4 disabled:opacity-50"
          >
            Remove selected photo
          </button>
        )}
        {!photo && avatarUrl && onRemove && (
          <button
            type="button"
            disabled={disabled || preparing}
            onClick={onRemove}
            className="text-sm text-destructive underline underline-offset-4 disabled:opacity-50"
          >
            Remove photo
          </button>
        )}
      </div>
    </div>
  );
}
