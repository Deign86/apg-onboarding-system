/** Over the interns whose internship is over, at the end of a list of interns to pick from: their last papers are made after it. */
export function PastInternsHead({ count }: { count: number }) {
  return (
    <div className="dpr-pop-h" role="presentation">
      <span>
        Past interns <span className="tabular-nums">{count}</span>
      </span>
    </div>
  );
}
