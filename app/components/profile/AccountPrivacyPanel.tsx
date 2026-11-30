"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { DELETE_ACCOUNT_CONFIRMATION } from "@/lib/gdpr/constants";

export default function AccountPrivacyPanel() {
  const router = useRouter();
  const { setUser } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [showDeleteForm, setShowDeleteForm] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    setExportError("");
    try {
      const res = await fetch("/api/users/me/export", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setExportError(data?.error ?? "Export impossible");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? "tairo-mes-donnees.json";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Export impossible");
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/users/me", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmation }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;
      if (!res.ok) {
        setDeleteError(data?.error ?? "Suppression impossible");
        return;
      }
      setUser(null);
      window.dispatchEvent(new Event("auth-changed"));
      router.push("/");
      router.refresh();
    } catch {
      setDeleteError("Suppression impossible");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mt-8 flex flex-col gap-6">
      <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <h2 className="font-semibold text-foreground mb-2">
          Mes données personnelles
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          Téléchargez une copie de vos informations (profil, réservations,
          messages, annonces) au format JSON — droit à la portabilité.
        </p>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="px-4 py-2.5 rounded-lg bg-brand-600 text-white text-sm font-medium hover:bg-brand-700 disabled:opacity-50"
        >
          {exporting ? "Préparation…" : "Exporter mes données"}
        </button>
        {exportError && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {exportError}
          </p>
        )}
      </div>

      <div className="bg-card rounded-2xl border border-red-200 shadow-sm p-6">
        <h2 className="font-semibold text-foreground mb-2">
          Supprimer mon compte
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          Efface vos données personnelles (profil, téléphone, pièces
          d&apos;identité, messages). L&apos;historique de facturation est
          conservé de façon anonymisée. Action irréversible.
        </p>

        {!showDeleteForm ? (
          <button
            type="button"
            onClick={() => setShowDeleteForm(true)}
            className="px-4 py-2.5 rounded-lg border border-red-300 text-red-700 text-sm font-medium hover:bg-red-50"
          >
            Supprimer mon compte…
          </button>
        ) : (
          <div className="flex flex-col gap-3 max-w-md">
            <label className="text-sm text-foreground">
              Mot de passe
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full px-4 py-3 border border-border rounded-lg focus:outline-none focus:border-brand-500 bg-background"
              />
            </label>
            <label className="text-sm text-foreground">
              Tapez{" "}
              <span className="font-mono font-semibold">
                {DELETE_ACCOUNT_CONFIRMATION}
              </span>{" "}
              pour confirmer
              <input
                type="text"
                autoComplete="off"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                className="mt-1 w-full px-4 py-3 border border-border rounded-lg focus:outline-none focus:border-brand-500 bg-background"
              />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={
                  deleting ||
                  !password ||
                  confirmation !== DELETE_ACCOUNT_CONFIRMATION
                }
                className="px-4 py-2.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? "Suppression…" : "Confirmer la suppression"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteForm(false);
                  setPassword("");
                  setConfirmation("");
                  setDeleteError("");
                }}
                disabled={deleting}
                className="px-4 py-2.5 rounded-lg border border-border text-sm text-foreground hover:bg-muted"
              >
                Annuler
              </button>
            </div>
            {deleteError && (
              <p className="text-sm text-red-600" role="alert">
                {deleteError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
