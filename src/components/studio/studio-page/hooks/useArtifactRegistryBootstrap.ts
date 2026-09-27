import { useEffect } from "react";
import { ArtifactRegistry } from "@/lib/artifact-registry";
import { ArtifactStoreFactory } from "@/lib/artifact-store/ArtifactStoreFactory";
import { PackRegistry } from "@/motion/registry/PackRegistry";

/**
 * One-time registry bootstrap: installs the artifact store and exposes the motion PackRegistry on `window`.
 */
export function useArtifactRegistryBootstrap() {
  useEffect(() => {
    if (!ArtifactRegistry.hasStore()) {
      ArtifactRegistry.setStore(ArtifactStoreFactory.create("api"));
    }
    if (typeof window !== "undefined") {
      (window as any).__PackRegistry = PackRegistry;
    }
  }, []);
}
