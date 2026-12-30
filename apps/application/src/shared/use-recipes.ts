"use client";
import {useLiveCatalogState} from "@/features/menu/live-catalog";


export function useRecipes(){
  const {recipes,failed,items}=useLiveCatalogState();
  return {recipes,status:failed?"offline":items?"connected":"loading"} as const;
}
