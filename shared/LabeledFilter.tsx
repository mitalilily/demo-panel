import { cloneElement, Fragment, isValidElement, useId, type ReactElement, type ReactNode } from "react";

export default function LabeledFilter({label,children}:{label:string;children:ReactNode}) {
  const generated=useId();
  const control=isValidElement(children)&&children.type!==Fragment ? children as ReactElement<Record<string,unknown>> : null;
  const id=typeof control?.props.id==="string"?control.props.id:generated;
  const labelId=`${generated}-label`;
  return <><label id={labelId} htmlFor={id}>{label}</label>{control?cloneElement(control,{id,"aria-labelledby":labelId,"aria-label":label}):<div role="group" aria-labelledby={labelId}>{children}</div>}</>;
}
