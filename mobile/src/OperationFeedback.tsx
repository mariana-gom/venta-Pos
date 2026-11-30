import React,{createContext,useContext,useState} from 'react';
export type OperationError={title?:string;text:string;detail?:string};
const Feedback=createContext<{error:OperationError|null;setError:React.Dispatch<React.SetStateAction<OperationError|null>>}>({error:null,setError:()=>{}});
export function OperationFeedbackProvider({children}:{children:React.ReactNode}){
 const [error,setError]=useState<OperationError|null>(null);
 return <Feedback.Provider value={{error,setError}}>{children}</Feedback.Provider>;
}
export const useOperationFeedback=()=>useContext(Feedback);
