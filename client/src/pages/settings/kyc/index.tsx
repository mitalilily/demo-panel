import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2, ShieldCheck, HelpCircle } from "lucide-react";
import { useKyc } from "./queries";
import { useAuth } from "@/contexts/AuthContext";
import { StepIndicator } from "./components/StepIndicator";
import { BusinessStructureStep } from "./components/BusinessStructureStep";
import { SelfieStep } from "./components/SelfieStep";
import { DocumentUploadStep } from "./components/DocumentUploadStep";
import { KycStatusBanner } from "./components/KycStatusBanner";
import { PanNumberRow } from "./components/PanNumberRow";
import { GstinRow } from "./components/GstinRow";
import { getRequiredDocuments, getOptionalDocuments, SELFIE_STEP_ENABLED, needsGstin } from "./config";
import { DocumentStatusGrid } from "./components/DocumentStatusGrid";
import { ThemedTour } from "@/components/common/ThemedTour";
import {
  getKycTourSteps,
  hasSeenKycTour,
  markKycTourSeen,
  resetKycTour,
} from "./tour";
import type { BusinessStructureFormValues } from "./schema";
import type { BusinessStructure, CompanyType } from "./types";

export default function KycPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: kyc, isLoading } = useKyc();

  const [currentStep, setCurrentStep] = useState(0);
  const [businessStructure, setBusinessStructure] =
    useState<BusinessStructure | null>(null);
  const [companyType, setCompanyType] = useState<CompanyType | undefined>();
  const [showTour, setShowTour] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [retakingSelfie, setRetakingSelfie] = useState(false);

  // Auto-show tour for first-time users once KYC data is loaded
  const hasAutoShownTour = useRef(false);
  useEffect(() => {
    if (kyc && kyc.status === "not_started" && !hasSeenKycTour() && !hasAutoShownTour.current) {
      hasAutoShownTour.current = true;
      setShowTour(true);
    }
  }, [kyc]);

  const handleTourClose = useCallback(() => {
    setShowTour(false);
    markKycTourSeen();
    setCurrentStep(0);
  }, []);

  const handleTourReplay = useCallback(() => {
    resetKycTour();
    setCurrentStep(0);
    setShowTour(true);
  }, []);

  // Tour needs to navigate form steps — pass setCurrentStep
  const tourSteps = useMemo(
    () => getKycTourSteps(setCurrentStep),
    [],
  );

  // Sync from server data on load
  const effectiveStructure = businessStructure || kyc?.businessStructure;
  const effectiveCompanyType = companyType || kyc?.companyType;

  const handleBusinessStructureNext = useCallback(
    (data: BusinessStructureFormValues) => {
      setBusinessStructure(data.businessStructure);
      setCompanyType(data.companyType);
      setCurrentStep(SELFIE_STEP_ENABLED ? 1 : 2);
    },
    [],
  );

  const handleSelfieNext = useCallback(() => setCurrentStep(2), []);
  const handleSubmitted = useCallback(() => {
    // Stay on page, the banner will update
  }, []);

  // Determine if we should show the form or the status view
  const isCompleted =
    kyc?.status === "verified" ||
    kyc?.status === "pending" ||
    kyc?.status === "verification_in_progress";

  // The document list wants room for three cards; the wizard forms read
  // better kept narrow.
  const showingDocuments = isCompleted || kyc?.status === "rejected";
  const containerWidth = showingDocuments
    ? "max-w-container-lg"
    : "max-w-container-sm";

  const requiredDocuments = useMemo(
    () =>
      effectiveStructure
        ? getRequiredDocuments(effectiveStructure, effectiveCompanyType)
        : [],
    [effectiveStructure, effectiveCompanyType],
  );

  const optionalDocuments = useMemo(
    () =>
      effectiveStructure
        ? getOptionalDocuments(effectiveStructure, effectiveCompanyType)
        : [],
    [effectiveStructure, effectiveCompanyType],
  );

  return (
    <div className={`mx-auto px-4 transition-[max-width] duration-300 sm:px-0 ${containerWidth}`}>
      {/* Page Header */}
      <div className="flex items-center justify-between mb-5 sm:mb-6 animate-fade-in-up">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => navigate("/settings")}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-primary hover:bg-primary/[0.06] transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-primary" />
            </div>
            <div data-tour="kyc-title">
              <h1 className="text-base sm:text-lg font-bold text-foreground">
                KYC Verification
              </h1>
              <p className="text-xs sm:text-xs text-muted">
                Verify your identity to unlock all features
              </p>
            </div>
          </div>
        </div>

        {kyc?.status === "not_started" && (
          <button
            type="button"
            onClick={handleTourReplay}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-primary hover:bg-primary/[0.06] transition-all"
            title="Show KYC guide"
            data-tour="kyc-help"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 text-primary animate-spin" />
        </div>
      )}

      {kyc && !isLoading && (
        <>
          <div className="mb-5 rounded-2xl border border-border-light bg-background-elevated p-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                Merchant ID
              </span>
              <code className="text-sm font-bold text-foreground">
                {kyc.merchantId || user?.merchantId || "Not assigned"}
              </code>
            </div>
          </div>

          {/* Status banner */}
          <KycStatusBanner status={kyc.status} className="mb-5" />

          {/* Completed / Pending view — show document statuses */}
          {isCompleted && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-background-elevated rounded-2xl border border-border-light p-5 sm:p-6"
            >
              <DocumentStatusGrid
                kyc={kyc}
                documents={requiredDocuments}
                optionalDocuments={optionalDocuments}
                onRetakeSelfie={() => setRetakingSelfie(true)}
              />

              <div className="mt-5 pt-4 border-t border-border-light space-y-1">
                {effectiveStructure && needsGstin(effectiveStructure) ? (
                  <GstinRow gstin={kyc.gstin} verified={kyc.status === "verified"} />
                ) : kyc.gstin ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    <span className="font-semibold text-foreground">GSTIN:</span>
                    <span className="font-mono">{kyc.gstin}</span>
                  </div>
                ) : null}
                <PanNumberRow panNumber={kyc.panNumber} verified={kyc.status === "verified"} />
                {kyc.cin && (
                  <p className="text-sm text-muted">
                    <span className="font-semibold text-foreground">
                      CIN:
                    </span>{" "}
                    {kyc.cin}
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {/* Rejected — show document statuses + re-submit */}
          {kyc.status === "rejected" && !resubmitting && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-background-elevated rounded-2xl border border-border-light p-5 sm:p-6"
            >
              <DocumentStatusGrid
                kyc={kyc}
                documents={requiredDocuments}
                optionalDocuments={optionalDocuments}
                onRetakeSelfie={() => setRetakingSelfie(true)}
              />

              <div className="mt-5 pt-5 border-t border-border-light">
                <button
                  type="button"
                  onClick={() => {
                    setResubmitting(true);
                    setCurrentStep(0);
                  }}
                  className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover shadow-md shadow-primary/20 hover:shadow-lg transition-all"
                >
                  Re-submit KYC
                </button>
              </div>
            </motion.div>
          )}

          {/* Form — show when not_started or re-submitting after rejection */}
          {(kyc.status === "not_started" || resubmitting) && (
            <>
              <div data-tour="kyc-steps">
                <StepIndicator currentStep={currentStep} />
              </div>

              <div data-tour="kyc-form">
                {/* Step components rendered directly — no AnimatePresence to avoid blank screen bugs */}
                {currentStep === 0 && (
                  <BusinessStructureStep
                    key="step-0"
                    kyc={kyc}
                    onNext={handleBusinessStructureNext}
                  />
                )}

                {currentStep === 1 && (
                  <SelfieStep
                    key="step-1"
                    kyc={kyc}
                    onNext={handleSelfieNext}
                    onBack={() => setCurrentStep(0)}
                  />
                )}

                {currentStep === 2 && (
                  <DocumentUploadStep
                    key="step-2"
                    kyc={kyc}
                    businessStructure={effectiveStructure || "individual"}
                    companyType={effectiveCompanyType}
                    onBack={() => setCurrentStep(SELFIE_STEP_ENABLED ? 1 : 0)}
                    onSubmitted={handleSubmitted}
                  />
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* Selfie re-take — the camera lives in the wizard step, reused here */}
      {retakingSelfie && kyc && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:items-center"
          onClick={() => setRetakingSelfie(false)}
        >
          <div
            className="w-full max-w-lg my-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <SelfieStep
              standalone
              kyc={kyc}
              onNext={() => setRetakingSelfie(false)}
              onBack={() => setRetakingSelfie(false)}
            />
          </div>
        </div>
      )}

      {/* KYC Tour */}
      <ThemedTour
        open={showTour}
        onClose={handleTourClose}
        steps={tourSteps}
      />
    </div>
  );
}
