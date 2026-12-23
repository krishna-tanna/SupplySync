import React, { useRef, useState } from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../../theme';
import { DemoBanner, PrimaryButton } from '../common/UI';

export function LiveInvoiceCameraModal({
  visible,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  onClose: () => void;
  onConfirm: (imageUri: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const handleCapture = async () => {
    setCameraError(null);
    if (!cameraRef.current) {
      setCameraError('Camera preview is not ready yet. Please try again.');
      return;
    }
    try {
      setCapturing(true);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.7,
        skipProcessing: false,
      });
      if (photo?.uri) {
        setCapturedUri(photo.uri);
      } else {
        setCameraError('Unable to capture photograph. Please retake.');
      }
    } catch {
      setCameraError(
        'Could not take photo on this device. Please verify camera permission and try again.'
      );
    } finally {
      setCapturing(false);
    }
  };

  const handleConfirm = () => {
    if (!capturedUri) return;
    const uri = capturedUri;
    setCapturedUri(null);
    onConfirm(uri);
  };

  const handleClose = () => {
    setCapturedUri(null);
    setCameraError(null);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <SafeAreaView style={styles.root}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={handleClose} style={styles.iconCircle}>
            <Ionicons name="close" size={22} color={colors.white} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <Text style={styles.topTitle}>Live Invoice Capture</Text>
            <Text style={styles.topSub}>Live camera only — gallery uploads disabled</Text>
          </View>
          <View style={styles.lockPill}>
            <Ionicons name="shield-checkmark" size={14} color={colors.white} />
            <Text style={styles.lockText}>Live Only</Text>
          </View>
        </View>

        {!permission ? (
          <View style={styles.center}>
            <Text style={styles.permText}>Checking camera permission...</Text>
          </View>
        ) : !permission.granted ? (
          <View style={styles.permBox}>
            <View style={styles.permIcon}>
              <Ionicons name="camera-outline" size={38} color={colors.leafGreen} />
            </View>
            <Text style={styles.permTitle}>Camera Permission Required</Text>
            <Text style={styles.permBody}>
              SupplySync AI requires live camera access to capture dispatch bills and invoices. Gallery selection and file uploads are intentionally disabled to preserve handover integrity.
            </Text>
            <PrimaryButton
              title="Grant Camera Access"
              icon="camera"
              onPress={requestPermission}
              style={{ width: '100%', marginTop: spacing.lg }}
            />
            <PrimaryButton
              title="Cancel"
              variant="secondary"
              onPress={handleClose}
              style={{ width: '100%', marginTop: spacing.sm }}
            />
          </View>
        ) : capturedUri ? (
          <View style={styles.previewWrap}>
            <Image source={{ uri: capturedUri }} style={styles.previewImg} resizeMode="contain" />
            <View style={styles.confirmPanel}>
              <DemoBanner
                text="Captured photograph will be linked locally to this shipment record. OCR extraction values are simulated demo data."
              />
              <View style={styles.confirmActions}>
                <PrimaryButton
                  title="Retake"
                  icon="refresh-outline"
                  variant="outline"
                  onPress={() => setCapturedUri(null)}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title="Confirm Photo"
                  icon="checkmark-circle-outline"
                  onPress={handleConfirm}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.cameraContainer}>
            <CameraView ref={cameraRef} style={styles.camera} facing="back" />
            <View style={styles.frameOverlay} pointerEvents="none">
              <View style={styles.invoiceFrame}>
                <Text style={styles.frameHint}>Align bill / invoice inside the frame</Text>
              </View>
            </View>
            {cameraError ? (
              <View style={styles.errorToast}>
                <Text style={styles.errorToastText}>{cameraError}</Text>
              </View>
            ) : null}
            <View style={styles.shutterBar}>
              <Text style={styles.noGalleryNote}>
                Gallery & Browse Files are disabled for invoice verification
              </Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handleCapture}
                disabled={capturing}
                style={styles.shutterOuter}
                accessibilityLabel="Capture invoice photo"
              >
                <View style={[styles.shutterInner, capturing && { opacity: 0.5 }]} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#131E16',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: '#1B2A1F',
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  topSub: {
    color: '#C7D3C9',
    fontSize: 11.5,
  },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.leafGreen,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  lockText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permText: {
    color: colors.white,
    fontSize: 14,
  },
  permBox: {
    flex: 1,
    backgroundColor: colors.ivory,
    margin: spacing.xl,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permIcon: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  permTitle: {
    ...typography.h2,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  permBody: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
  cameraContainer: {
    flex: 1,
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  frameOverlay: {
    position: 'absolute',
    inset: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    paddingBottom: 140,
  },
  invoiceFrame: {
    width: '100%',
    height: '72%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.8)',
    borderRadius: radius.lg,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: spacing.md,
  },
  frameHint: {
    color: colors.white,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    fontSize: 12,
    fontWeight: '600',
  },
  errorToast: {
    position: 'absolute',
    top: spacing.lg,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.error,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  errorToastText: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  shutterBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(19, 30, 22, 0.88)',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  noGalleryNote: {
    color: '#D7E2D9',
    fontSize: 12,
    textAlign: 'center',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.white,
  },
  previewWrap: {
    flex: 1,
    backgroundColor: '#131E16',
  },
  previewImg: {
    flex: 1,
    width: '100%',
  },
  confirmPanel: {
    backgroundColor: colors.ivory,
    padding: spacing.lg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    gap: spacing.md,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
});
