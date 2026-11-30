import React,{createContext,useContext,useRef,useState} from 'react';
export type WorkspaceContextValue={id:string;initial:Record<string,any>;change:(key:string,value:any)=>void;beforeConfirm:()=>Promise<void>;complete:(sale:any)=>Promise<void>;cancel:()=>Promise<void>;otherCommitted:Record<string,number>};
export const SaleWorkspaceContext=createContext<WorkspaceContextValue|null>(null);
export function useDraftField<T>(key:string,initial:T|(()=>T)):[T,React.Dispatch<React.SetStateAction<T>>]{
 const ctx=useContext(SaleWorkspaceContext);const [value,setValue]=useState<T>(()=>ctx&&key in ctx.initial?ctx.initial[key]:typeof initial==='function'?(initial as ()=>T)():initial);const ref=useRef(value);ref.current=value;
 const set:React.Dispatch<React.SetStateAction<T>>=next=>{const v=typeof next==='function'?(next as (old:T)=>T)(ref.current):next;ref.current=v;setValue(v);ctx?.change(key,v);};return [value,set];
}
